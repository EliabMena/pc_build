"""Carga de benchmarks de FPS y puntajes de rendimiento (spec 1.6).

Lee únicamente copias congeladas y aprobadas de `fps-openml`, `fps-gpucheck` y
`perf-blender`, enlaza cada registro con la identidad normalizada de GPU/CPU
del spec 1.3 y escribe en las tablas de `api/` (spec 1.4). No crea ni altera
el esquema y nunca inventa datos.

Reglas:
- Una fuente `sin_verificar` no se carga sin aprobación explícita del usuario
  (spec 1.1). Las fuentes omitidas se informan, no se cargan en silencio.
- El FPS se guarda como rango. Si la fuente publica un punto, mínimo = máximo.
- Los registros duplicados o contradictorios se marcan con `is_suspicious`;
  no se borran. Un valor no representable por el esquema se informa.
- Ejecutar la carga dos veces no duplica filas.

Uso:
    uv run python -m pc_builder_data.benchmarks --database-url "$DATABASE_URL"
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import zipfile
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import pandas as pd
import psycopg

from pc_builder_data.carga import _upsert_source, validate_source
from pc_builder_data.fuentes import hash_copy
from pc_builder_data.juegos import approved_game_mapping, proposal_status
from pc_builder_data.nombres import (
    AliasTable,
    CanonicalIndex,
    NameRecord,
    build_index,
    load_alias_table,
    match_name,
)

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
REPORT_PATH = Path("informes") / "1.6-benchmarks-puntajes.json"
CONGELADO = Path("congelado")
FUENTES_PATH = Path("fuentes.json")
PCPART_JSON = CONGELADO / "pcpart" / "data" / "json"

FPS_SOURCES = ("fps-openml", "fps-gpucheck")
SCORE_SOURCES = ("perf-blender",)
DEFAULT_SOURCES = SUPPORTED_SOURCES = (*FPS_SOURCES, *SCORE_SOURCES)

OPENML_FILE = CONGELADO / "fps-openml" / "dataset_44992.pq"
GPUCHECK_FILE = CONGELADO / "fps-gpucheck" / "archive.zip"
BLENDER_FILE = CONGELADO / "perf-blender" / "benchmarks-query.json"

# Mes declarado por el dataset original de fps-openml (fuentes_internas.json).
OPENML_RECORDED_AT = date(2020, 6, 1)
# Un FPS fuera de este orden de magnitud es imposible para hardware de consumo.
MAX_PLAUSIBLE_FPS = Decimal("1000")
CHUNK_SIZE = 1000

RESOLUTIONS = {
    "1080": "1920x1080",
    "1080.0": "1920x1080",
    "1440": "2560x1440",
    "1440.0": "2560x1440",
    "2160": "3840x2160",
    "2160.0": "3840x2160",
    "1920x1080": "1920x1080",
    "2560x1440": "2560x1440",
    "3440x1440": "3440x1440",
    "3840x2160": "3840x2160",
}

QUALITIES = {
    "low": "low",
    "med": "medium",
    "medium": "medium",
    "high": "high",
    "max": "ultra",
    "ultra": "ultra",
}


class SourceNotApproved(RuntimeError):
    """La fuente congelada no está aprobada para carga (spec 1.1)."""


class UnreadableSource(RuntimeError):
    """La copia congelada no tiene el formato declarado."""


@dataclass(frozen=True)
class FpsRecord:
    """Un benchmark de FPS de una fuente, con identidades resueltas."""

    source: str
    source_record_id: str
    gpu_identity: str | None
    cpu_identity: str | None
    game_name: str
    resolution: str | None
    quality: str | None
    fps_min: Decimal | None
    fps_max: Decimal | None
    measurement_type: str
    recorded_at: date | None
    raw_gpu: str
    raw_cpu: str | None = None
    raw_game: str = ""
    issue: str | None = None


@dataclass(frozen=True)
class ScoreRecord:
    """Un puntaje de rendimiento de CPU o GPU."""

    source: str
    source_record_id: str
    kind: str
    device_identity: str | None
    benchmark: str
    score: Decimal | None
    measurement_type: str
    recorded_at: date | None
    raw_device: str
    issue: str | None = None


@dataclass
class LoadResult:
    """Filas listas para insertar y motivos para no insertar."""

    fps: list[FpsRecord] = field(default_factory=list)
    scores: list[ScoreRecord] = field(default_factory=list)
    skipped: list[dict[str, str]] = field(default_factory=list)


@dataclass(frozen=True)
class IdentityIndexes:
    """Índices canónicos de GPU y CPU construidos desde `pcpart`."""

    table: AliasTable
    gpu: CanonicalIndex
    cpu: CanonicalIndex

    def gpu_identity(self, raw: str) -> str | None:
        return _match_identity("gpu", raw, self.gpu, self.table)

    def cpu_identity(self, raw: str) -> str | None:
        return _match_identity("cpu", raw, self.cpu, self.table)


def _match_identity(
    kind: str,
    raw: str,
    index: CanonicalIndex,
    table: AliasTable,
) -> str | None:
    cleaned = str(raw or "").strip()
    if not cleaned:
        return None
    result = match_name(
        NameRecord(source="benchmarks", kind=kind, raw=cleaned, occurrences=1),
        index,
        table,
    )
    return result.identity


def _decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    if not number.is_finite():
        return None
    return number.quantize(Decimal("0.01"))


def resolution(value: Any) -> str | None:
    """Normaliza la resolución a `ancho x alto` o devuelve None."""

    if value is None:
        return None
    text = str(value).strip().lower()
    if text.endswith(".0"):
        text = text[:-2]
    return RESOLUTIONS.get(text)


def quality(value: Any) -> str | None:
    if value is None:
        return None
    return QUALITIES.get(str(value).strip().lower())


def build_identity_indexes(root: Path = DEFAULT_ROOT) -> IdentityIndexes:
    """Índices de GPU (chip) y CPU (nombre) desde la copia congelada de pcpart."""

    table = load_alias_table(root)
    gpu_rows = json.loads(
        (root / PCPART_JSON / "video-card.json").read_text(encoding="utf-8")
    )
    cpu_rows = json.loads(
        (root / PCPART_JSON / "cpu.json").read_text(encoding="utf-8")
    )
    gpu_records = [
        NameRecord(
            source="pcpart",
            kind="gpu",
            raw=str(row.get("chipset", "")),
            occurrences=1,
        )
        for row in gpu_rows
        if str(row.get("chipset", "")).strip()
    ]
    cpu_records = [
        NameRecord(
            source="pcpart",
            kind="cpu",
            raw=str(row.get("name", "")),
            occurrences=1,
        )
        for row in cpu_rows
        if str(row.get("name", "")).strip()
    ]
    gpu_index, _ = build_index("gpu", gpu_records, table)
    cpu_index, _ = build_index("cpu", cpu_records, table)
    return IdentityIndexes(table=table, gpu=gpu_index, cpu=cpu_index)


def _openml_raw(root: Path) -> list[dict[str, Any]]:
    frame = pd.read_parquet(
        root / OPENML_FILE,
        columns=["GpuName", "CpuName", "GameName", "GameResolution", "GameSetting", "FPS"],
    )
    return frame.to_dict(orient="records")


def _gpucheck_raw(root: Path) -> list[dict[str, Any]]:
    path = root / GPUCHECK_FILE
    with zipfile.ZipFile(path) as archive:
        names = [name for name in archive.namelist() if name.lower().endswith(".json")]
        if not names:
            raise UnreadableSource(f"{path} no contiene un JSON")
        payload = json.loads(archive.read(names[0]))
    if not isinstance(payload, list):
        raise UnreadableSource(f"{path} no contiene una lista de GPUs")
    return [
        item for item in payload if isinstance(item, dict) and item.get("Name")
    ]


def _blender_raw(root: Path) -> list[list[Any]]:
    payload = json.loads((root / BLENDER_FILE).read_text(encoding="utf-8"))
    rows = payload.get("rows")
    if not isinstance(rows, list):
        raise UnreadableSource(f"{root / BLENDER_FILE} no tiene una lista de filas")
    return [row for row in rows if isinstance(row, list) and len(row) >= 3]


def parse_openml(
    raw: Sequence[Mapping[str, Any]],
    indexes: IdentityIndexes,
) -> LoadResult:
    """Cada fila del Parquet es una medición puntual (mínimo = máximo)."""

    result = LoadResult()
    for index, row in enumerate(raw):
        gpu_raw = str(row.get("GpuName") or "").strip()
        cpu_raw = str(row.get("CpuName") or "").strip()
        game_raw = str(row.get("GameName") or "").strip()
        fps = _decimal(row.get("FPS"))
        res = resolution(row.get("GameResolution"))
        qual = quality(row.get("GameSetting"))
        issue = None
        if not gpu_raw:
            result.skipped.append(
                {"source": "fps-openml", "record": f"#{index}", "reason": "gpu vacía"}
            )
            continue
        if not game_raw:
            result.skipped.append(
                {"source": "fps-openml", "record": f"#{index}", "reason": "juego vacío"}
            )
            continue
        if fps is None or fps <= 0:
            result.skipped.append(
                {
                    "source": "fps-openml",
                    "record": f"#{index}",
                    "reason": "FPS no representable (el esquema exige > 0)",
                }
            )
            continue
        if fps > MAX_PLAUSIBLE_FPS:
            issue = f"FPS fuera de rango plausible (> {MAX_PLAUSIBLE_FPS})"
        if res is None:
            issue = (issue + "; " if issue else "") + "resolución no reconocida"
        if qual is None:
            issue = (issue + "; " if issue else "") + "calidad no reconocida"
        result.fps.append(
            FpsRecord(
                source="fps-openml",
                source_record_id=f"dataset_44992.pq#{index}",
                gpu_identity=indexes.gpu_identity(gpu_raw),
                cpu_identity=indexes.cpu_identity(cpu_raw),
                game_name=game_raw,
                resolution=res or str(row.get("GameResolution")),
                quality=qual or str(row.get("GameSetting")),
                fps_min=fps,
                fps_max=fps,
                measurement_type="measured",
                recorded_at=OPENML_RECORDED_AT,
                raw_gpu=gpu_raw,
                raw_cpu=cpu_raw,
                raw_game=game_raw,
                issue=issue,
            )
        )
    return result


def parse_gpucheck(
    raw: Sequence[Mapping[str, Any]],
    indexes: IdentityIndexes,
) -> LoadResult:
    """Estructura: Settings -> calidad -> resolución -> juegos.

    La fuente solo publica mínimo y promedio. El promedio es su valor
    declarado para el juego; se guarda como punto (mínimo = máximo) porque
    `fps_max` significa máximo medido, no promedio.
    """

    result = LoadResult()
    for index, gpu in enumerate(raw):
        gpu_raw = str(gpu.get("Name") or "").strip()
        settings = gpu.get("Settings")
        if not isinstance(settings, dict):
            continue
        for qual_raw, qualities in settings.items():
            if not isinstance(qualities, dict):
                continue
            for res_raw, resolutions in (qualities.get("Resolution") or {}).items():
                if not isinstance(resolutions, dict):
                    continue
                for entry in resolutions.get("Games") or []:
                    if not isinstance(entry, dict):
                        continue
                    game_raw = str(entry.get("Game_Name") or "").strip()
                    if not game_raw:
                        continue
                    fps = _decimal(entry.get("Avg_FPS"))
                    res = resolution(res_raw)
                    qual = quality(qual_raw)
                    record_id = f"gpus.json#{index}:{qual_raw}/{res_raw}/{game_raw}"
                    if fps is None or fps <= 0:
                        result.skipped.append(
                            {
                                "source": "fps-gpucheck",
                                "record": record_id,
                                "reason": "FPS promedio no representable (> 0)",
                            }
                        )
                        continue
                    issue = None
                    if fps > MAX_PLAUSIBLE_FPS:
                        issue = (
                            f"FPS fuera de rango plausible (> {MAX_PLAUSIBLE_FPS})"
                        )
                    if res is None:
                        issue = (issue + "; " if issue else "") + (
                            "resolución no reconocida"
                        )
                    if qual is None:
                        issue = (issue + "; " if issue else "") + (
                            "calidad no reconocida"
                        )
                    result.fps.append(
                        FpsRecord(
                            source="fps-gpucheck",
                            source_record_id=record_id,
                            gpu_identity=indexes.gpu_identity(gpu_raw),
                            cpu_identity=None,
                            game_name=game_raw,
                            resolution=res or str(res_raw),
                            quality=qual or str(qual_raw),
                            fps_min=fps,
                            fps_max=fps,
                            measurement_type="estimated",
                            recorded_at=None,
                            raw_gpu=gpu_raw,
                            raw_game=game_raw,
                            issue=issue,
                        )
                    )
    return result


def _blender_kind(compute_type: str) -> str:
    return "cpu" if compute_type.upper() == "CPU" else "gpu"


def parse_blender(
    raw: Sequence[Sequence[Any]],
    indexes: IdentityIndexes,
) -> LoadResult:
    """Puntaje por dispositivo y backend (CPU, OPTIX, HIP, METAL, ONEAPI, CUDA)."""

    result = LoadResult()
    for index, row in enumerate(raw):
        device_raw = str(row[0] or "").strip()
        compute = str(row[1] or "").strip().upper()
        score = _decimal(row[2])
        if not device_raw or not compute:
            result.skipped.append(
                {
                    "source": "perf-blender",
                    "record": f"benchmarks-query.json#{index}",
                    "reason": "dispositivo o tipo de cómputo vacío",
                }
            )
            continue
        if score is None or score < 0:
            result.skipped.append(
                {
                    "source": "perf-blender",
                    "record": f"benchmarks-query.json#{index}",
                    "reason": "puntaje no representable (el esquema exige >= 0)",
                }
            )
            continue
        kind = _blender_kind(compute)
        identity = (
            indexes.cpu_identity(device_raw)
            if kind == "cpu"
            else indexes.gpu_identity(device_raw)
        )
        result.scores.append(
            ScoreRecord(
                source="perf-blender",
                source_record_id=f"benchmarks-query.json#{index}",
                kind=kind,
                device_identity=identity,
                benchmark=f"blender_opendata_{compute.lower()}",
                score=score,
                measurement_type="measured",
                recorded_at=None,
                raw_device=device_raw,
            )
        )
    return result


def _source_record(root: Path, source_id: str) -> dict[str, Any]:
    payload = json.loads((root / FUENTES_PATH).read_text(encoding="utf-8"))
    source = next(
        (
            item
            for item in payload.get("sources", [])
            if item.get("id") == source_id
        ),
        None,
    )
    if source is None:
        raise RuntimeError(f"fuentes.json no registra la fuente {source_id}")
    return source


def load_source(root: Path, source_id: str) -> dict[str, Any]:
    """Valida aprobación y huella SHA-256 de la copia congelada."""

    source = _source_record(root, source_id)
    if source.get("approved_for_load") is not True:
        raise SourceNotApproved(
            f"la fuente {source_id} no está aprobada para carga "
            f"(licencia: {source.get('license')}; "
            f"verificación: {source.get('license_verification')}). "
            "El usuario debe aprobarla explícitamente antes de usarla en 1.6."
        )
    copy_path = root / str(source.get("path") or "")
    digest, scope = hash_copy(source_id, copy_path)
    validate_source(source, digest)
    if source.get("hash_scope") != scope:
        raise RuntimeError(
            f"el alcance de la huella de {source_id} no coincide con la copia"
        )
    return source


def _group_suspicious(
    records: Sequence[FpsRecord],
) -> dict[str, str]:
    """Marca duplicados y contradicciones por combinación lógica."""

    groups: dict[tuple[Any, ...], list[FpsRecord]] = defaultdict(list)
    for record in records:
        key = (
            record.source,
            record.gpu_identity,
            record.cpu_identity,
            record.game_name,
            record.resolution,
            record.quality,
        )
        groups[key].append(record)
    notes: dict[str, str] = {}
    for group in groups.values():
        values = {(item.fps_min, item.fps_max) for item in group}
        if len(values) > 1:
            note = (
                "valores contradictorios para la misma combinación "
                "GPU/CPU/juego/resolución/calidad en la fuente"
            )
            for item in group:
                notes[item.source_record_id] = note
        if len(group) > len(values):
            for item in group:
                if item.source_record_id not in notes:
                    notes[item.source_record_id] = (
                        "la fuente repite el registro; se conserva una fila marcada"
                    )
    return notes


def _chunks(items: Sequence[Any], size: int) -> Iterable[Sequence[Any]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


def _load_component_ids(
    conn: psycopg.Connection,
    root: Path,
    indexes: IdentityIndexes,
    kind: str,
) -> tuple[dict[str, int], dict[str, int]]:
    """Identidad normalizada -> componente representante del catálogo.

    El esquema de 1.4 exige `gpu_id`/`cpu_id` apuntando a una pieza. La
    identidad de 1.3 puede agrupar varias piezas (p. ej. todas las RTX 3070
    de distintos ensambladores); se elige un representante determinista:
    primero una tarjeta de referencia y, si no hay, el id más bajo. No se
    inventan piezas.
    """

    file_name = "video-card.json" if kind == "gpu" else "cpu.json"
    record_prefix = Path(file_name).stem
    rows = json.loads((root / PCPART_JSON / file_name).read_text(encoding="utf-8"))
    identity_by_record: dict[str, str] = {}
    for index, row in enumerate(rows):
        raw = (
            str(row.get("chipset", ""))
            if kind == "gpu"
            else str(row.get("name", ""))
        )
        identity = (
            indexes.gpu_identity(raw) if kind == "gpu" else indexes.cpu_identity(raw)
        )
        if identity:
            identity_by_record[f"{record_prefix}#{index}"] = identity

    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT c.id, c.source_record_id, c.name "
            "FROM components c JOIN data_sources s ON s.id = c.source_id "
            "WHERE s.code = 'pcpart' AND c.category = %s",
            (kind,),
        )
        components = cursor.fetchall()

    candidates: dict[str, list[tuple[bool, int]]] = defaultdict(list)
    for component_id, record_id, name in components:
        identity = identity_by_record.get(str(record_id))
        if identity is None:
            continue
        reference = True
        if kind == "gpu":
            normalized = match_name(
                NameRecord(
                    source="pcpart", kind="gpu", raw=str(name), occurrences=1
                ),
                indexes.gpu,
                indexes.table,
            )
            reference = normalized.board_partner is None
        candidates[identity].append((reference, int(component_id)))

    chosen: dict[str, int] = {}
    counts: dict[str, int] = {}
    for identity, items in candidates.items():
        items.sort(key=lambda item: (not item[0], item[1]))
        chosen[identity] = items[0][1]
        counts[identity] = len(items)
    return chosen, counts


@dataclass
class GameCache:
    """Juegos ya presentes en la base, indexados por appid y nombre."""

    by_id: dict[int, dict[str, Any]] = field(default_factory=dict)
    by_name: dict[str, int] = field(default_factory=dict)
    by_app_id: dict[int, int] = field(default_factory=dict)

    @classmethod
    def load(cls, conn: psycopg.Connection) -> "GameCache":
        cache = cls()
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT id, name, steam_app_id, requirements FROM games"
            )
            for game_id, name, app_id, requirements in cursor.fetchall():
                entry = {
                    "id": int(game_id),
                    "name": str(name),
                    "app_id": int(app_id) if app_id is not None else None,
                    "requirements": requirements,
                }
                cache.by_id[entry["id"]] = entry
                cache.by_name[entry["name"].lower()] = entry["id"]
                if entry["app_id"] is not None:
                    cache.by_app_id[entry["app_id"]] = entry["id"]
        return cache

    def get(self, game_id: int) -> dict[str, Any]:
        return self.by_id[game_id]


def _merge_games(
    conn: psycopg.Connection,
    cache: GameCache,
    target_id: int,
    duplicate_id: int,
) -> None:
    """Une dos juegos que resultaron ser el mismo appid de Steam."""

    if target_id == duplicate_id:
        return
    duplicate = cache.get(duplicate_id)
    with conn.cursor() as cursor:
        cursor.execute(
            "UPDATE fps_benchmarks SET game_id = %s WHERE game_id = %s",
            (target_id, duplicate_id),
        )
        if duplicate["requirements"] and not cache.get(target_id)["requirements"]:
            cursor.execute(
                "UPDATE games SET requirements = %s WHERE id = %s",
                (json.dumps(duplicate["requirements"]), target_id),
            )
        cursor.execute("DELETE FROM games WHERE id = %s", (duplicate_id,))
    cache.by_name.pop(duplicate["name"].lower(), None)
    if duplicate["app_id"] is not None:
        cache.by_app_id.pop(duplicate["app_id"], None)
    cache.by_id.pop(duplicate_id, None)


def resolve_game(
    conn: psycopg.Connection,
    cache: GameCache,
    source: str,
    raw_name: str,
    mapping: Mapping[tuple[str, str], tuple[str, int | None]],
) -> int:
    """Devuelve el id de `games`; usa el nombre aprobado si existe.

    Si una carga anterior creó el juego con el nombre crudo de la fuente y la
    lista aprobada asigna un nombre de Steam, la fila se renombra en el lugar
    (y se une con otra fila del mismo appid) para no duplicar benchmarks.
    """

    raw = raw_name.strip()
    mapped = mapping.get((source, raw.lower()))
    name = mapped[0] if mapped else raw
    app_id = mapped[1] if mapped else None

    raw_id = cache.by_name.get(raw.lower())
    app_id_id = cache.by_app_id.get(app_id) if app_id is not None else None
    name_id = cache.by_name.get(name.lower())

    existing_id = app_id_id or raw_id or name_id
    if existing_id is None:
        with conn.cursor() as cursor:
            cursor.execute(
                "INSERT INTO games (name, steam_app_id) VALUES (%s, %s) RETURNING id",
                (name, app_id),
            )
            existing_id = int(cursor.fetchone()[0])
        cache.by_id[existing_id] = {
            "id": existing_id,
            "name": name,
            "app_id": app_id,
            "requirements": {},
        }
        cache.by_name[name.lower()] = existing_id
        if app_id is not None:
            cache.by_app_id[app_id] = existing_id
        return existing_id

    for duplicate in {raw_id, app_id_id, name_id} - {None, existing_id}:
        _merge_games(conn, cache, existing_id, int(duplicate))

    entry = cache.get(existing_id)
    if entry["name"] != name or entry["app_id"] != app_id:
        previous_name = entry["name"].lower()
        previous_app = entry["app_id"]
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE games SET name = %s, steam_app_id = %s WHERE id = %s",
                (name, app_id, existing_id),
            )
        if cache.by_name.get(previous_name) == existing_id:
            cache.by_name.pop(previous_name, None)
        entry["name"] = name
        cache.by_name[name.lower()] = existing_id
        if previous_app is not None and cache.by_app_id.get(previous_app) == existing_id:
            cache.by_app_id.pop(previous_app, None)
        entry["app_id"] = app_id
        if app_id is not None:
            cache.by_app_id[app_id] = existing_id
    return existing_id


def _insert_fps(
    conn: psycopg.Connection,
    source_id: int,
    records: Sequence[FpsRecord],
    game_ids: Mapping[str, int],
    components: Mapping[str, Mapping[str, int]],
) -> tuple[int, int]:
    """Inserta filas nuevas; devuelve (insertadas, ya existentes)."""

    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT gpu_id, COALESCE(cpu_id, 0), game_id, resolution, quality, "
            "fps_min, fps_max FROM fps_benchmarks WHERE source_id = %s",
            (source_id,),
        )
        existing = {
            (
                int(gpu),
                int(cpu),
                int(game),
                str(res),
                str(qual),
                Decimal(str(fps_min)),
                Decimal(str(fps_max)),
            )
            for gpu, cpu, game, res, qual, fps_min, fps_max in cursor.fetchall()
        }

    pending: list[tuple[Any, ...]] = []
    skipped_existing = 0
    for record in records:
        key = (
            components["gpu"][record.gpu_identity],
            components["cpu"][record.cpu_identity]
            if record.cpu_identity
            else 0,
            game_ids[record.game_name],
            record.resolution,
            record.quality,
            record.fps_min,
            record.fps_max,
        )
        if key in existing:
            skipped_existing += 1
            continue
        existing.add(key)
        pending.append(
            (
                components["gpu"][record.gpu_identity],
                components["cpu"][record.cpu_identity]
                if record.cpu_identity
                else None,
                game_ids[record.game_name],
                record.resolution,
                record.quality,
                record.fps_min,
                record.fps_max,
                source_id,
                record.measurement_type,
                record.recorded_at,
                record.issue is not None,
                record.issue,
            )
        )

    sql = (
        "INSERT INTO fps_benchmarks "
        "(gpu_id, cpu_id, game_id, resolution, quality, fps_min, fps_max, "
        "source_id, measurement_type, recorded_at, is_suspicious, issue_note) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
    )
    with conn.cursor() as cursor:
        for chunk in _chunks(pending, CHUNK_SIZE):
            cursor.executemany(sql, chunk)
    return len(pending), skipped_existing


def _insert_scores(
    conn: psycopg.Connection,
    source_id: int,
    records: Sequence[ScoreRecord],
    components: Mapping[str, Mapping[str, int]],
) -> int:
    sql = (
        "INSERT INTO performance_scores "
        "(component_id, benchmark, score, source_id, measurement_type, "
        "recorded_at, is_suspicious, issue_note) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s) "
        "ON CONFLICT (component_id, benchmark, source_id) DO UPDATE SET "
        "score = EXCLUDED.score, measurement_type = EXCLUDED.measurement_type, "
        "recorded_at = EXCLUDED.recorded_at, "
        "is_suspicious = EXCLUDED.is_suspicious, issue_note = EXCLUDED.issue_note"
    )
    values = [
        (
            components[record.kind][record.device_identity],
            record.benchmark,
            record.score,
            source_id,
            record.measurement_type,
            record.recorded_at,
            record.issue is not None,
            record.issue,
        )
        for record in records
    ]
    with conn.cursor() as cursor:
        for chunk in _chunks(values, CHUNK_SIZE):
            cursor.executemany(sql, chunk)
    return len(values)


def _unmatched_gpu(records: Sequence[FpsRecord]) -> dict[str, int]:
    counter: Counter[str] = Counter()
    for record in records:
        if record.gpu_identity is None and record.raw_gpu:
            counter[record.raw_gpu] += 1
    return dict(sorted(counter.items()))


def _unmatched_cpu(records: Sequence[FpsRecord]) -> dict[str, int]:
    counter: Counter[str] = Counter()
    for record in records:
        if record.cpu_identity is None and record.raw_cpu:
            counter[record.raw_cpu] += 1
    return dict(sorted(counter.items()))


def _unmatched_scores(records: Sequence[ScoreRecord]) -> dict[str, int]:
    counter: Counter[str] = Counter()
    for record in records:
        if record.device_identity is None:
            counter[record.raw_device] += 1
    return dict(sorted(counter.items()))


def _series_gpu(identity: str) -> tuple[str, int] | None:
    name = identity.upper()
    if any(
        token in name for token in ("QUADRO", "TESLA", "WORKSTATION", "PRO ")
    ):
        return None
    for family, pattern in (
        ("RTX", r"\bRTX\s+(\d{3,4})"),
        ("GTX", r"\bGTX\s+(\d{3,4})"),
        ("RX", r"\bRX\s+(\d{3,4})"),
    ):
        match = re.search(pattern, name)
        if match:
            digits = match.group(1)
            if len(digits) >= 4:
                series = (
                    int(digits[:2]) * 100
                    if family == "GTX"
                    else int(digits[0]) * 1000
                )
            else:
                series = int(digits[0]) * 100
            return family, series
    return None


def _series_cpu(identity: str) -> tuple[str, int] | None:
    name = identity.upper()
    match = re.search(r"\bRYZEN\s+\d+\s+(\d{3,4})", name)
    if match:
        return "Ryzen", int(match.group(1)[0]) * 1000
    match = re.search(r"\bI[3579]-(\d{3,5})", name)
    if match:
        digits = match.group(1)
        generation = int(digits[:2]) if len(digits) > 4 else int(digits[0])
        return "Intel Core", generation
    match = re.search(r"\bCORE\s+ULTRA\s+\d+\s+(\d{3})", name)
    if match:
        return "Intel Core Ultra", int(match.group(1)[0])
    return None


def _generation_reach(
    identities: Iterable[str], series: Any
) -> dict[str, Any]:
    best: dict[str, dict[str, Any]] = {}
    for identity in sorted(identities):
        parsed = series(identity)
        if parsed is None:
            continue
        family, value = parsed
        current = best.get(family)
        if current is None or value > current["value"]:
            best[family] = {"value": value, "example": identity}
    return {
        family: {"generation": item["value"], "example": item["example"]}
        for family, item in sorted(best.items())
    }


def build_report(
    conn: psycopg.Connection,
    root: Path,
    sources: Sequence[dict[str, Any]],
    skipped_sources: Sequence[dict[str, str]],
    parsed: Mapping[str, LoadResult],
    loaded_fps: Mapping[str, int],
    loaded_scores: Mapping[str, int],
    component_counts: Mapping[str, Mapping[str, int]],
    game_identities: Mapping[str, set[str]],
) -> dict[str, Any]:
    """Resumen calculado desde la base y las fuentes congeladas."""

    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT count(*) FROM fps_benchmarks WHERE source_id IN "
            "(SELECT id FROM data_sources WHERE code = ANY(%s))",
            ([source["id"] for source in sources],),
        )
        fps_total = int(cursor.fetchone()[0])
        cursor.execute(
            "SELECT count(DISTINCT gpu_id), count(DISTINCT cpu_id) "
            "FROM fps_benchmarks"
        )
        gpus, cpus = cursor.fetchone()
        cursor.execute(
            "SELECT count(*) FROM performance_scores s "
            "JOIN data_sources d ON d.id = s.source_id WHERE d.code = ANY(%s)",
            ([source["id"] for source in sources],),
        )
        scores_total = int(cursor.fetchone()[0])
        cursor.execute("SELECT count(*) FROM games")
        games_total = int(cursor.fetchone()[0])
        cursor.execute(
            "SELECT count(*) FROM games WHERE steam_app_id IS NOT NULL"
        )
        games_with_app = int(cursor.fetchone()[0])
        cursor.execute(
            "SELECT count(DISTINCT game_id) FROM fps_benchmarks"
        )
        games_with_data = int(cursor.fetchone()[0])
        cursor.execute(
            "SELECT count(*) FROM fps_benchmarks WHERE is_suspicious"
        )
        suspicious = int(cursor.fetchone()[0])
        cursor.execute(
            "SELECT d.code, count(f.id) FROM data_sources d "
            "LEFT JOIN fps_benchmarks f ON f.source_id = d.id "
            "WHERE d.code = ANY(%s) GROUP BY d.code",
            ([source["id"] for source in sources],),
        )
        fps_by_source = {str(code): int(count) for code, count in cursor.fetchall()}
        cursor.execute(
            "SELECT d.code, count(s.id) FROM data_sources d "
            "LEFT JOIN performance_scores s ON s.source_id = d.id "
            "WHERE d.code = ANY(%s) GROUP BY d.code",
            ([source["id"] for source in sources],),
        )
        scores_by_source = {
            str(code): int(count) for code, count in cursor.fetchall()
        }

    all_fps = [record for result in parsed.values() for record in result.fps]
    all_scores = [record for result in parsed.values() for record in result.scores]
    loaded_identities = [
        record.gpu_identity
        for record in all_fps
        if record.gpu_identity is not None
        and record.source in loaded_fps
    ]
    loaded_cpu_identities = [
        record.cpu_identity
        for record in all_fps
        if record.cpu_identity is not None and record.source in loaded_fps
    ]

    source_reports = []
    for source in sources:
        source_id = str(source["id"])
        result = parsed.get(source_id, LoadResult())
        fps_records = [record for record in result.fps if record.source in FPS_SOURCES]
        source_reports.append(
            {
                "id": source_id,
                "name": source.get("name"),
                "license": source.get("license"),
                "license_verification": source.get("license_verification"),
                "hash": source.get("hash"),
                "format": source.get("format"),
                "downloaded_at": source.get("downloaded_at"),
                "records_in_source": len(result.fps) + len(result.scores),
                "fps_loaded": fps_by_source.get(source_id, 0),
                "scores_loaded": scores_by_source.get(source_id, 0),
                "unmatched_gpu": _unmatched_gpu(fps_records)
                if source_id in FPS_SOURCES
                else {},
                "unmatched_cpu": _unmatched_cpu(fps_records)
                if source_id in FPS_SOURCES
                else {},
                "unmatched_devices": _unmatched_scores(result.scores)
                if source_id in SCORE_SOURCES
                else {},
                "skipped": list(result.skipped),
            }
        )

    return {
        "schema": "1.6",
        "title": "Carga de benchmarks de FPS y puntajes de rendimiento",
        "sources": source_reports,
        "skipped_sources": list(skipped_sources),
        "totals": {
            "fps_records": fps_total,
            "performance_scores": scores_total,
            "gpus_with_data": int(gpus or 0),
            "cpus_with_data": int(cpus or 0),
            "games_with_data": games_with_data,
            "games_total": games_total,
            "games_with_steam_app_id": games_with_app,
            "suspicious_records": suspicious,
        },
        "generation_reach": {
            "fps_gpu": _generation_reach(set(loaded_identities), _series_gpu),
            "fps_cpu": _generation_reach(set(loaded_cpu_identities), _series_cpu),
            "scores_cpu": _generation_reach(
                {
                    record.device_identity
                    for record in all_scores
                    if record.kind == "cpu"
                    and record.source in loaded_scores
                    and record.device_identity
                },
                _series_cpu,
            ),
            "scores_gpu": _generation_reach(
                {
                    record.device_identity
                    for record in all_scores
                    if record.kind == "gpu"
                    and record.source in loaded_scores
                    and record.device_identity
                },
                _series_gpu,
            ),
        },
        "identity_mapping": {
            "source": "pcpart (chipset para GPU; nombre para CPU)",
            "gpu_identities_in_catalog": len(component_counts.get("gpu", {})),
            "cpu_identities_in_catalog": len(component_counts.get("cpu", {})),
            "game_names_seen": {
                source: len(names)
                for source, names in sorted(game_identities.items())
            },
        },
        "juegos": proposal_status(root),
        "notes": [
            "FPS de fps-openml: una fila del Parquet es una medición puntual; "
            "se guarda con mínimo = máximo. Esta versión no trae rangos de "
            "10 FPS (los valores tienen un decimal).",
            "FPS de fps-gpucheck: la fuente publica mínimo y promedio. Se "
            "guarda el promedio como punto; `fps_max` es máximo medido, no "
            "promedio, y no se inventa un máximo.",
            "Puntajes de Blender: se conserva el backend de cada fila "
            "(cpu, optix, hip, metal, oneapi, cuda) en el nombre del benchmark.",
            "Procedencia: `fps_benchmarks` y `performance_scores` guardan "
            "`source_id` (migración 0002 de api/); no hay columna de "
            "identificador de registro de origen. Los IDs de origen se "
            "conservan en el análisis, no en la base.",
            "La identidad de GPU de 1.3 es de chip, pero `fps_benchmarks.gpu_id` "
            "exige una pieza: se enlaza al representante determinista de la "
            "identidad (tarjeta de referencia o id más bajo). No se crean "
            "piezas sintéticas.",
            "Registros sin identidad no se cargan: quedan listados en "
            "unmatched_gpu/unmatched_cpu, no se descartan en silencio.",
            "La antigüedad se toma del mes declarado por la fuente original de "
            "fps-openml (junio 2020). fps-gpucheck y perf-blender no declaran "
            "fecha de medición: recorded_at queda NULL.",
            "fps-gpucheck se carga como aprobada_academico (CC0 declarada en "
            "Kaggle, procedencia gpucheck.com, términos sin verificar). "
            "Cualquier fuente no aprobada se omite y se lista con su motivo.",
        ],
    }


def load_benchmarks(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
    sources: Sequence[str] = DEFAULT_SOURCES,
) -> dict[str, Any]:
    """Carga benchmarks y puntajes; no confirma la transacción."""

    root = Path(root)
    unknown = [source for source in sources if source not in SUPPORTED_SOURCES]
    if unknown:
        raise RuntimeError(f"fuentes no soportadas por 1.6: {', '.join(unknown)}")

    indexes = build_identity_indexes(root)
    approved: list[dict[str, Any]] = []
    skipped_sources: list[dict[str, str]] = []
    parsed: dict[str, LoadResult] = {}
    for source_id in SUPPORTED_SOURCES:
        if source_id not in sources:
            continue
        try:
            source = load_source(root, source_id)
        except SourceNotApproved as error:
            skipped_sources.append({"id": source_id, "reason": str(error)})
            continue
        approved.append(source)
        if source_id == "fps-openml":
            parsed[source_id] = parse_openml(_openml_raw(root), indexes)
        elif source_id == "fps-gpucheck":
            parsed[source_id] = parse_gpucheck(_gpucheck_raw(root), indexes)
        elif source_id == "perf-blender":
            parsed[source_id] = parse_blender(_blender_raw(root), indexes)

    if not approved:
        raise SourceNotApproved(
            "ninguna fuente de 1.6 está aprobada para carga: "
            + "; ".join(f"{item['id']}: {item['reason']}" for item in skipped_sources)
        )

    reported = {item["id"] for item in skipped_sources}
    for source_id in SUPPORTED_SOURCES:
        if source_id in sources or source_id in reported:
            continue
        reason = "no solicitada en esta ejecución"
        if source_id == "fps-gpucheck":
            reason = (
                "licencia sin verificar: no se carga sin aprobación explícita "
                "del usuario (spec 1.1)"
            )
        skipped_sources.append({"id": source_id, "reason": reason})

    source_ids = {source["id"]: _upsert_source(conn, source) for source in approved}
    component_ids: dict[str, dict[str, int]] = {}
    component_counts: dict[str, dict[str, int]] = {}
    for kind in ("gpu", "cpu"):
        chosen, counts = _load_component_ids(conn, root, indexes, kind)
        component_ids[kind] = chosen
        component_counts[kind] = counts

    mapping = approved_game_mapping(root)
    cache = GameCache.load(conn)
    loaded_fps: dict[str, int] = {}
    loaded_scores: dict[str, int] = {}
    for source_id, result in parsed.items():
        if source_id in FPS_SOURCES:
            notes = _group_suspicious(result.fps)
            records = [
                record
                for record in result.fps
                if record.gpu_identity in component_ids["gpu"]
                and (record.cpu_identity is None or record.cpu_identity in component_ids["cpu"])
            ]
            records = [
                FpsRecord(
                    **{
                        **record.__dict__,
                        "issue": notes.get(record.source_record_id, record.issue),
                    }
                )
                for record in records
            ]
            game_ids = {
                record.game_name: resolve_game(
                    conn, cache, source_id, record.game_name, mapping
                )
                for record in records
            }
            inserted, _existing = _insert_fps(
                conn,
                source_ids[source_id],
                records,
                game_ids,
                component_ids,
            )
            loaded_fps[source_id] = inserted
        else:
            records = [
                record
                for record in result.scores
                if record.device_identity in component_ids[record.kind]
            ]
            loaded_scores[source_id] = _insert_scores(
                conn, source_ids[source_id], records, component_ids
            )

    game_identities = {
        source_id: {record.game_name for record in result.fps}
        for source_id, result in parsed.items()
        if result.fps
    }
    return build_report(
        conn,
        root,
        approved,
        skipped_sources,
        parsed,
        loaded_fps,
        loaded_scores,
        component_counts,
        game_identities,
    )


def _write_report(report: dict[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Carga benchmarks de FPS y puntajes de rendimiento en PostgreSQL."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=DEFAULT_ROOT,
        help="Carpeta datos/ del proyecto (por defecto, la del paquete).",
    )
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL"),
        help="Cadena de conexión de PostgreSQL (o DATABASE_URL).",
    )
    parser.add_argument(
        "--source",
        action="append",
        default=[],
        metavar="ID",
        help=(
            "Fuente a cargar (fps-openml, fps-gpucheck, perf-blender). "
            "Repetir para varias. Por defecto, las aprobadas de FPS y puntajes."
        ),
    )
    parser.add_argument(
        "--report",
        type=Path,
        default=None,
        help="Ruta del informe de salida (por defecto, datos/informes/...).",
    )
    args = parser.parse_args(argv)
    if not args.database_url:
        parser.error("falta --database-url o la variable DATABASE_URL")

    root = args.root.resolve()
    sources = tuple(args.source) if args.source else DEFAULT_SOURCES
    try:
        with psycopg.connect(args.database_url) as conn:
            report = load_benchmarks(conn, root, sources)
    except SourceNotApproved as error:
        print(f"Bloqueo de carga: {error}", file=sys.stderr)
        return 2

    output = args.report or root / REPORT_PATH
    _write_report(report, output)
    totals = report["totals"]
    print(
        f"Benchmarks cargados: {totals['fps_records']} FPS, "
        f"{totals['performance_scores']} puntajes, "
        f"{totals['gpus_with_data']} GPU, {totals['cpus_with_data']} CPU, "
        f"{totals['games_with_data']} juegos. Informe en {output}"
    )
    for item in report["skipped_sources"]:
        print(f"Fuente omitida {item['id']}: {item['reason']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
