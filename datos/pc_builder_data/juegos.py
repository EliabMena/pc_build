"""Lista de juegos y requisitos de Steam (spec 1.6).

Dos responsabilidades:
1. Proponer entre 30 y 60 juegos con más datos de FPS y un `steam_appid`
   confirmado. La lista queda como propuesta hasta que el usuario la apruebe.
2. Descargar los requisitos de sistema con el endpoint no oficial
   `appdetails` de Steam, a 1 petición cada 2 segundos, solo después de la
   aprobación explícita del usuario. Las respuestas crudas se congelan en
   `datos/congelado/steam-req/` y la fuente se registra en `fuentes.json`.

Sin aprobación no se descarga nada y no se carga ninguna fuente
`sin_verificar` (spec 1.1).

Uso:
    uv run python -m pc_builder_data.juegos propose
    uv run python -m pc_builder_data.juegos download --database-url "$DATABASE_URL"
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import psycopg

from pc_builder_data.carga import _upsert_source
from pc_builder_data.fuentes import (
    load_records,
    sha256_tree,
    write_fuentes_json,
)

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
PROPOSAL_PATH = Path("juegos.json")
FUENTES_PATH = Path("fuentes.json")
CONGELADO = Path("congelado")
OPENML_FILE = CONGELADO / "fps-openml" / "dataset_44992.pq"
GPUCHECK_FILE = CONGELADO / "fps-gpucheck" / "archive.zip"
STEAM_REQ_DIR = CONGELADO / "steam-req"
STEAM_DETAILS_URL = (
    "https://store.steampowered.com/api/appdetails?appids={app_id}&l=english"
)
STEAM_SEARCH_URL = (
    "https://store.steampowered.com/api/storesearch/?term={term}&cc=US&l=english"
)
USER_AGENT = "pc-builder-datos/0.1 (spec 1.6)"
MIN_GAMES = 30
MAX_GAMES = 60
DEFAULT_LIMIT = 45
MIN_INTERVAL = 2.0
MAX_ATTEMPTS = 5
RETRY_PAUSE = 30.0
STATUS_PROPOSAL = "propuesta_pendiente_aprobacion"
STATUS_APPROVED = "aprobada"
GAME_SOURCES = ("fps-openml", "fps-gpucheck")
SOURCE_VIEW_FIELDS = (
    "license",
    "license_verification",
    "license_obligations",
    "approved_for_load",
    "state",
    "license_observed",
    "license_observed_url",
    "authorization",
    "cita_informe",
)


class ProposalError(RuntimeError):
    """La propuesta no cumple el spec 1.6."""


class ProposalNotApproved(ProposalError):
    """La descarga exige aprobación explícita del usuario."""


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ProposalError(f"{path} no contiene un objeto JSON")
    return payload


def load_proposal(root: Path = DEFAULT_ROOT) -> dict[str, Any]:
    path = Path(root) / PROPOSAL_PATH
    if not path.is_file():
        raise ProposalError(
            f"falta {PROPOSAL_PATH.as_posix()}: el usuario debe aprobar la lista"
        )
    return _read_json(path)


def game_identity(game: Mapping[str, Any]) -> str:
    """Huella estable de la identidad autorizada de un juego.

    Incluye appid, nombre y nombres de origen que alimentan sus FPS. No
    incluye campos derivados (puntos), evidencias ni fechas: un cambio de
    identidad o appid debe invalidar la aprobación.
    """

    payload = {
        "steam_app_id": int(game.get("steam_app_id") or 0),
        "name": str(game.get("name") or "").strip(),
        "steam_name": str(game.get("steam_name") or "").strip(),
        "benchmark_names": {
            str(source): sorted(str(name) for name in names or [])
            for source, names in sorted(
                (game.get("benchmark_names") or {}).items()
            )
        },
    }
    canonical = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def authorized_games(
    games: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    """Registro revisable de las identidades que el usuario aprobó."""

    return [
        {
            "steam_app_id": int(game["steam_app_id"]),
            "name": str(game.get("name") or ""),
            "digest": game_identity(game),
        }
        for game in sorted(games, key=lambda item: int(item["steam_app_id"]))
    ]


def _authorized_digests(approval: Mapping[str, Any]) -> set[str]:
    return {
        str(item.get("digest"))
        for item in approval.get("authorized_games") or []
        if isinstance(item, dict) and item.get("digest")
    }


def is_approved(proposal: Mapping[str, Any]) -> bool:
    """Aprobación válida solo para identidades incluidas en la autorización.

    La autorización cubre un conjunto de juegos; quitar juegos sigue siendo
    válido (el usuario permitió descartar los que fallen), pero añadir o
    sustituir identidades exige una aprobación nueva.
    """

    approval = proposal.get("approval")
    if (
        proposal.get("status") != STATUS_APPROVED
        or not isinstance(approval, dict)
        or approval.get("games_approved") is not True
    ):
        return False
    authorized = _authorized_digests(approval)
    games = proposal.get("games") or []
    if not authorized or not games:
        return False
    return all(
        isinstance(game, dict) and game_identity(game) in authorized
        for game in games
    )


def _pending_approval(notes: str | None = None) -> dict[str, Any]:
    return {
        "games_approved": False,
        "approved_by": None,
        "approved_at": None,
        "steam_terms_accepted": False,
        "notes": notes
        or (
            "Pendiente de aprobación explícita del usuario. Sin ella no se "
            "descargan requisitos ni se cargan fuentes sin verificar."
        ),
    }


def terms_accepted(proposal: Mapping[str, Any]) -> bool:
    approval = proposal.get("approval")
    return isinstance(approval, dict) and approval.get("steam_terms_accepted") is True


def proposal_status(root: Path = DEFAULT_ROOT) -> dict[str, Any]:
    """Estado de la lista para el informe de benchmarks; nunca falla."""

    try:
        proposal = load_proposal(root)
    except ProposalError as error:
        return {
            "path": PROPOSAL_PATH.as_posix(),
            "status": "ausente",
            "approved": False,
            "reason": str(error),
        }
    games = proposal.get("games") or []
    approval = proposal.get("approval")
    return {
        "path": PROPOSAL_PATH.as_posix(),
        "status": proposal.get("status"),
        "approved": is_approved(proposal),
        "steam_terms_accepted": terms_accepted(proposal),
        "games": len(games),
        "note": approval.get("notes") if isinstance(approval, dict) else None,
    }


def source_snapshot(root: Path = DEFAULT_ROOT) -> dict[str, dict[str, Any]]:
    """Vista de las fuentes de juegos tomada de `fuentes.json`.

    `juegos.json` no repite licencias ni aprobaciones: esta vista se recalcula
    desde la fuente única de verdad para que no pueda quedar desactualizada.
    """

    payload = _read_json(Path(root) / FUENTES_PATH)
    by_id = {
        source.get("id"): source
        for source in payload.get("sources", [])
        if isinstance(source, dict)
    }
    snapshot: dict[str, dict[str, Any]] = {}
    for source_id in GAME_SOURCES:
        record = by_id.get(source_id)
        if record is None:
            raise ProposalError(f"fuentes.json no registra la fuente {source_id}")
        snapshot[source_id] = {
            field: record.get(field) for field in SOURCE_VIEW_FIELDS
        }
    return snapshot


def approved_game_mapping(
    root: Path = DEFAULT_ROOT,
) -> dict[tuple[str, str], tuple[str, int | None]]:
    """(fuente, nombre de origen) -> (nombre aprobado, steam_app_id).

    Solo se aplica con la lista aprobada. Sin aprobación, la carga usa el
    nombre tal como lo publica la fuente y no inventa un appid.
    """

    try:
        proposal = load_proposal(root)
    except ProposalError:
        return {}
    if not is_approved(proposal):
        return {}
    mapping: dict[tuple[str, str], tuple[str, int | None]] = {}
    for game in proposal.get("games") or []:
        if not isinstance(game, dict):
            continue
        name = str(game.get("name") or "").strip()
        app_id = game.get("steam_app_id")
        if not name or not isinstance(app_id, int):
            continue
        for source, names in (game.get("benchmark_names") or {}).items():
            for raw in names or []:
                key = str(raw).strip().lower()
                if key:
                    mapping[(str(source), key)] = (name, app_id)
    return mapping


def game_points(root: Path = DEFAULT_ROOT) -> dict[str, dict[str, int]]:
    """Puntos de datos por juego y fuente, desde las copias congeladas."""

    root = Path(root)
    points: dict[str, dict[str, int]] = {source: {} for source in GAME_SOURCES}

    frame = pd.read_parquet(root / OPENML_FILE, columns=["GameName"])
    counts = frame["GameName"].value_counts()
    points["fps-openml"] = {
        str(name): int(count) for name, count in counts.items() if int(count) > 0
    }

    with zipfile.ZipFile(root / GPUCHECK_FILE) as archive:
        names = [name for name in archive.namelist() if name.lower().endswith(".json")]
        if not names:
            raise ProposalError(f"{GPUCHECK_FILE.as_posix()} no contiene un JSON")
        payload = json.loads(archive.read(names[0]))
    counter: Counter[str] = Counter()
    for gpu in payload:
        if not isinstance(gpu, dict):
            continue
        for qualities in (gpu.get("Settings") or {}).values():
            if not isinstance(qualities, dict):
                continue
            for resolutions in (qualities.get("Resolution") or {}).values():
                if not isinstance(resolutions, dict):
                    continue
                for entry in resolutions.get("Games") or []:
                    if isinstance(entry, dict) and entry.get("Game_Name"):
                        counter[str(entry["Game_Name"])] += 1
    points["fps-gpucheck"] = dict(counter)
    return points


def normalize_name(value: str) -> str:
    text = value.replace("™", " ").replace("®", " ").replace("©", " ")
    text = unicodedata.normalize("NFKD", text)
    text = text.encode("ascii", "ignore").decode("ascii").lower()
    text = text.replace("&", " and ")
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


ACCESSORY_WORDS = (
    "soundtrack",
    "dlc",
    "season pass",
    "expansion",
    "demo",
    "starter pack",
    "shortcut kit",
    "ultimate bundle",
    "currency",
    "artbook",
)


def _name_score(query: str, candidate: str) -> float:
    left = normalize_name(query)
    right = normalize_name(candidate)
    if not left or not right:
        return 0.0
    if left == right:
        return 1.0
    if left in right or right in left:
        score = 0.92
    else:
        left_tokens = set(left.split())
        right_tokens = set(right.split())
        if not left_tokens or not right_tokens:
            return 0.0
        score = len(left_tokens & right_tokens) / len(left_tokens | right_tokens)
    if any(word in right for word in ACCESSORY_WORDS):
        score -= 0.2
    return max(0.0, round(score, 4))


def fetch_json(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def steam_search(
    term: str, *, fetch: Callable[[str], bytes] = fetch_json
) -> dict[str, Any] | None:
    """Confirma un appid con la búsqueda pública de la tienda (sin requisitos)."""

    url = STEAM_SEARCH_URL.format(term=urllib.parse.quote(term))
    payload = json.loads(fetch(url).decode("utf-8", errors="replace"))
    items = [
        item
        for item in payload.get("items", [])
        if item.get("type") == "app" and item.get("id") and item.get("name")
    ]
    if not items:
        return None
    best = max(
        items,
        key=lambda item: (
            _name_score(term, str(item["name"])),
            -len(normalize_name(str(item["name"]))),
        ),
    )
    score = _name_score(term, str(best["name"]))
    if score < 0.85:
        return None
    return {
        "steam_app_id": int(best["id"]),
        "steam_name": str(best["name"]),
        "app_id_confirmed": True,
        "app_id_score": round(score, 2),
        "app_id_source": url,
    }


def _merge_entries(entries: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """Une entradas del mismo appid sumando sus nombres de origen."""

    merged: dict[int, dict[str, Any]] = {}
    for entry in entries:
        app_id = int(entry["steam_app_id"])
        current = merged.get(app_id)
        if current is None:
            merged[app_id] = {
                **entry,
                "benchmark_names": {
                    source: list(names)
                    for source, names in (entry.get("benchmark_names") or {}).items()
                },
            }
            continue
        for source, names in (entry.get("benchmark_names") or {}).items():
            bucket = current["benchmark_names"].setdefault(source, [])
            for raw in names:
                if raw not in bucket:
                    bucket.append(raw)
    return list(merged.values())


def _entry_points(
    entry: Mapping[str, Any], points: Mapping[str, Mapping[str, int]]
) -> int:
    total = 0
    for source, names in (entry.get("benchmark_names") or {}).items():
        for raw in names or []:
            total += int(points.get(str(source), {}).get(str(raw), 0))
    return total


def build_proposal(
    root: Path = DEFAULT_ROOT,
    *,
    limit: int = DEFAULT_LIMIT,
    search: Callable[[str], dict[str, Any] | None] | None = steam_search,
    max_candidates: int | None = None,
) -> dict[str, Any]:
    """Arma la propuesta ordenada por volumen de datos.

    Con `search=None` solo se conservan las entradas ya confirmadas en
    `juegos.json` y se recalculan sus puntos (útil tras curar alias).
    """

    root = Path(root)
    points = game_points(root)
    existing: dict[str, Any] | None = None
    try:
        existing = load_proposal(root)
    except ProposalError:
        existing = None
    previous = (
        [
            entry
            for entry in existing.get("games") or []
            if isinstance(entry, dict)
            and entry.get("app_id_confirmed") is True
            and isinstance(entry.get("steam_app_id"), int)
        ]
        if existing is not None
        else []
    )
    approved_existing = existing is not None and is_approved(existing)

    covered: set[tuple[str, str]] = set()
    for entry in previous:
        for source, names in (entry.get("benchmark_names") or {}).items():
            for raw in names or []:
                covered.add((str(source), str(raw).strip().lower()))

    found: list[dict[str, Any]] = _merge_entries(previous)
    if search is not None:
        candidates: list[tuple[int, str, str]] = []
        for source in GAME_SOURCES:
            for raw, count in points.get(source, {}).items():
                if (source, raw.strip().lower()) in covered:
                    continue
                candidates.append((count, source, raw))
        candidates.sort(key=lambda item: (-item[0], item[1], item[2]))
        if max_candidates is not None:
            candidates = candidates[:max_candidates]
        for _count, source, raw in candidates:
            match = search(raw)
            if not match:
                continue
            found.append(
                {
                    "name": match["steam_name"],
                    "steam_name": match["steam_name"],
                    "steam_app_id": match["steam_app_id"],
                    "app_id_confirmed": True,
                    "app_id_score": match.get("app_id_score"),
                    "app_id_source": match.get("app_id_source"),
                    "benchmark_names": {source: [raw]},
                }
            )

    entries = _merge_entries(found)
    for entry in entries:
        entry["data_points"] = _entry_points(entry, points)
    entries = [entry for entry in entries if entry["data_points"] > 0]
    entries.sort(key=lambda entry: (-entry["data_points"], entry["name"]))
    entries = entries[:limit]

    approved = False
    if approved_existing:
        authorized = _authorized_digests(existing["approval"])
        digests = [game_identity(entry) for entry in entries]
        if entries and all(digest in authorized for digest in digests):
            approved = True
            approval = copy.deepcopy(existing["approval"])
            approval["authorized_games"] = authorized_games(entries)
        else:
            approval = _pending_approval(
                "La lista cambió respecto de la aprobación vigente: hay juegos "
                "nuevos o identidades sustituidas. La autorización anterior "
                "solo cubre los juegos ya aprobados; se requiere aprobación "
                "nueva para añadir o sustituir juegos."
            )
    else:
        approval = _pending_approval()

    return {
        "schema": "1.6",
        "status": STATUS_APPROVED if approved else STATUS_PROPOSAL,
        "generated_at": datetime.now(timezone.utc)
        .replace(microsecond=0)
        .isoformat()
        .replace("+00:00", "Z"),
        "criteria": {
            "min_games": MIN_GAMES,
            "max_games": MAX_GAMES,
            "ranking": "puntos de datos de FPS en fps-openml y fps-gpucheck",
            "steam_confirmation": (
                "búsqueda pública de Steam Store; se guarda la URL de evidencia"
            ),
        },
        "approval": approval,
        "sources": source_snapshot(root),
        "games": entries,
    }


def validate_proposal(
    proposal: Mapping[str, Any],
    points: Mapping[str, Mapping[str, int]],
) -> None:
    games = proposal.get("games")
    if not isinstance(games, list):
        raise ProposalError("juegos.json no tiene una lista games")
    if not MIN_GAMES <= len(games) <= MAX_GAMES:
        raise ProposalError(
            f"la lista debe tener entre {MIN_GAMES} y {MAX_GAMES} juegos; "
            f"tiene {len(games)}"
        )
    seen: set[int] = set()
    for entry in games:
        if not isinstance(entry, dict):
            raise ProposalError("cada juego debe ser un objeto")
        name = str(entry.get("name") or "").strip()
        app_id = entry.get("steam_app_id")
        if not name:
            raise ProposalError("un juego no tiene nombre")
        if not isinstance(app_id, int) or app_id <= 0:
            raise ProposalError(f"{name}: steam_app_id inválido")
        if app_id in seen:
            raise ProposalError(f"{name}: steam_app_id repetido ({app_id})")
        seen.add(app_id)
        if entry.get("app_id_confirmed") is not True:
            raise ProposalError(f"{name}: appid sin confirmar")
        if not entry.get("app_id_source"):
            raise ProposalError(f"{name}: falta la evidencia del appid")
        names = entry.get("benchmark_names")
        if not isinstance(names, dict) or not names:
            raise ProposalError(f"{name}: falta benchmark_names")
        total = 0
        for source, raw_names in names.items():
            if source not in GAME_SOURCES:
                raise ProposalError(f"{name}: fuente desconocida {source}")
            for raw in raw_names or []:
                count = points.get(source, {}).get(str(raw))
                if not count:
                    raise ProposalError(
                        f"{name}: {source} no tiene datos para {raw!r}"
                    )
                total += int(count)
        if total <= 0:
            raise ProposalError(f"{name}: sin datos en las fuentes")


def _write_proposal(payload: dict[str, Any], root: Path) -> Path:
    path = Path(root) / PROPOSAL_PATH
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return path


class Throttle:
    """Espera al menos `interval` segundos entre peticiones."""

    def __init__(
        self,
        interval: float = MIN_INTERVAL,
        *,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.interval = interval
        self.sleep = sleep
        self.clock = clock
        self.last: float | None = None

    def wait(self) -> None:
        if self.last is not None:
            elapsed = self.clock() - self.last
            if elapsed < self.interval:
                self.sleep(self.interval - elapsed)
        self.last = self.clock()


def fetch_with_retry(
    url: str,
    *,
    fetch: Callable[[str], bytes] = fetch_json,
    throttle: Throttle | None = None,
    sleep: Callable[[float], None] = time.sleep,
    attempts: int = MAX_ATTEMPTS,
) -> bytes:
    """Descarga con pausa y reintento ante 429 (límite de Steam)."""

    last_error: Exception | None = None
    for attempt in range(attempts):
        if throttle is not None:
            throttle.wait()
        try:
            return fetch(url)
        except urllib.error.HTTPError as error:
            last_error = error
            if error.code == 429:
                retry_after = (
                    error.headers.get("Retry-After") if error.headers else None
                )
                try:
                    pause = (
                        float(retry_after)
                        if retry_after
                        else RETRY_PAUSE * (attempt + 1)
                    )
                except ValueError:
                    pause = RETRY_PAUSE * (attempt + 1)
                sleep(pause)
                continue
            raise
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            last_error = error
            sleep(2**attempt)
    raise RuntimeError(f"no se pudo descargar {url}: {last_error}") from last_error


def _requirements_from_response(app_id: int, body: bytes) -> dict[str, Any]:
    payload = json.loads(body.decode("utf-8", errors="replace"))
    entry = payload.get(str(app_id))
    if not isinstance(entry, dict) or not entry.get("success"):
        raise ProposalError(
            f"Steam respondió sin datos para appid {app_id}: "
            f"{str(entry)[:200] if entry is not None else 'sin entrada'}"
        )
    data = entry.get("data") or {}
    requirements = data.get("pc_requirements")
    if not isinstance(requirements, dict):
        requirements = {}
    return {
        "minimum": requirements.get("minimum"),
        "recommended": requirements.get("recommended"),
        "source": "steam-req",
        "app_id": app_id,
    }


def _confirm_response(
    app_id: int,
    body: bytes,
    entry: Mapping[str, Any],
) -> dict[str, Any]:
    """Confirma que el appid es el juego aprobado y publica requisitos."""

    payload = json.loads(body.decode("utf-8", errors="replace"))
    item = payload.get(str(app_id))
    if not isinstance(item, dict) or not item.get("success"):
        raise ProposalError(f"Steam no devolvió datos para el appid {app_id}")
    data = item.get("data") or {}
    steam_name = str(data.get("name") or "").strip()
    app_type = str(data.get("type") or "").strip()
    if app_type != "game":
        raise ProposalError(
            f"appid {app_id} no es un juego (tipo {app_type or 'desconocido'})"
        )
    expected = [
        str(entry.get("steam_name") or "").strip(),
        str(entry.get("name") or "").strip(),
    ]
    score = max(
        (_name_score(steam_name, candidate) for candidate in expected if candidate),
        default=0.0,
    )
    if not steam_name or score < 0.85:
        raise ProposalError(
            f"appid {app_id}: el nombre de Steam {steam_name!r} no coincide "
            f"con la lista {expected[0]!r}"
        )
    requirements = data.get("pc_requirements")
    if not isinstance(requirements, dict) or not (
        requirements.get("minimum") or requirements.get("recommended")
    ):
        raise ProposalError(f"appid {app_id}: Steam no publica requisitos")
    return {
        "steam_name": steam_name,
        "type": app_type,
        "score": round(score, 2),
        "requirements": {
            "minimum": requirements.get("minimum"),
            "recommended": requirements.get("recommended"),
            "source": "steam-req",
            "app_id": app_id,
        },
    }


def download_requirements(
    root: Path = DEFAULT_ROOT,
    *,
    fetch: Callable[[str], bytes] = fetch_json,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
    interval: float = MIN_INTERVAL,
    now: Callable[[], datetime] | None = None,
) -> dict[str, Any]:
    """Congela los requisitos de la lista aprobada; nunca sobrescribe."""

    root = Path(root)
    proposal = load_proposal(root)
    if not is_approved(proposal):
        raise ProposalNotApproved(
            "la lista de juegos no está aprobada por el usuario: no se "
            "descargan requisitos"
        )
    if not terms_accepted(proposal):
        raise ProposalNotApproved(
            "falta la aceptación explícita de los términos de Steam en "
            "juegos.json (approval.steam_terms_accepted)"
        )
    points = game_points(root)
    validate_proposal(proposal, points)

    target = root / STEAM_REQ_DIR
    target.mkdir(parents=True, exist_ok=True)
    throttle = Throttle(interval, sleep=sleep, clock=clock)
    downloaded: list[int] = []
    preserved: list[int] = []
    removed: list[dict[str, Any]] = []
    changed = False
    for game in list(proposal["games"]):
        app_id = int(game["steam_app_id"])
        destination = target / f"{app_id}.json"
        try:
            if destination.exists():
                body = destination.read_bytes()
                confirmed = _confirm_response(app_id, body, game)
                preserved.append(app_id)
            else:
                body = fetch_with_retry(
                    STEAM_DETAILS_URL.format(app_id=app_id),
                    fetch=fetch,
                    throttle=throttle,
                    sleep=sleep,
                )
                confirmed = _confirm_response(app_id, body, game)
                destination.write_bytes(body)
                downloaded.append(app_id)
        except ProposalError as error:
            removed.append(
                {
                    "steam_app_id": app_id,
                    "name": game.get("name"),
                    "reason": str(error),
                }
            )
            continue
        if (
            game.get("steam_confirmed_name") != confirmed["steam_name"]
            or game.get("steam_type") != confirmed["type"]
            or game.get("steam_name_score") != confirmed["score"]
        ):
            game["steam_confirmed_name"] = confirmed["steam_name"]
            game["steam_type"] = confirmed["type"]
            game["steam_name_score"] = confirmed["score"]
            changed = True

    if removed:
        removed_ids = {item["steam_app_id"] for item in removed}
        proposal["games"] = [
            game
            for game in proposal["games"]
            if int(game["steam_app_id"]) not in removed_ids
        ]
        approval = proposal.get("approval")
        if isinstance(approval, dict) and is_approved(proposal):
            approval["authorized_games"] = authorized_games(proposal["games"])
        proposal["removed"] = removed
        changed = True
    if changed:
        proposal["generated_at"] = (
            datetime.now(timezone.utc)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )
        _write_proposal(proposal, root)

    validate_proposal(proposal, game_points(root))
    _register_steam_source(root, proposal, target, now=now)
    return {
        "downloaded": downloaded,
        "preserved": preserved,
        "removed": removed,
        "path": target.relative_to(root).as_posix(),
    }


def _register_steam_source(
    root: Path,
    proposal: Mapping[str, Any],
    target: Path,
    *,
    now: Callable[[], datetime] | None = None,
) -> dict[str, Any]:
    moment = (now or (lambda: datetime.now(timezone.utc)))().replace(microsecond=0)
    stamp = moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    path = Path(root) / FUENTES_PATH
    previous = load_records(path)
    record = {
        "id": "steam-req",
        "name": "Steam Store appdetails (requisitos de sistema)",
        "state": "congelada",
        "registered_at": (previous.get("steam-req") or {}).get("registered_at")
        or stamp,
        "downloaded_at": stamp,
        "source_url": (
            "https://store.steampowered.com/api/appdetails?appids=<steam_appid>"
        ),
        "format": "JSON",
        "license": "Términos de Steam (API no oficial)",
        "license_verification": "unverified",
        "license_obligations": [
            "cumplir los términos de Steam y el límite de 1 petición cada 2 segundos",
            "usar los datos solo dentro del fin académico del proyecto",
        ],
        "license_detail": (
            "El endpoint appdetails no es una API oficial de Steam; su uso "
            "queda sujeto a los términos de Steam. El usuario aprobó la "
            "descarga al aprobar la lista de juegos."
        ),
        "license_url": "https://store.steampowered.com/legal/",
        "license_observed": None,
        "license_observed_url": None,
        "approved_for_load": terms_accepted(proposal),
        "authorization": "aprobación explícita del usuario de la lista de juegos",
        "hash": sha256_tree(target),
        "hash_algorithm": "sha256",
        "hash_scope": "tree",
        "path": target.relative_to(root).as_posix(),
        "commit": None,
        "version": None,
        "notes": (
            "Respuestas crudas por appid, fuera de Git por decisión del "
            "usuario. No se sobrescriben: la copia congelada es la única "
            "recuperable."
        ),
        "reason": None,
    }
    records = [item for item in previous.values() if item.get("id") != "steam-req"]
    records.append(record)
    write_fuentes_json(path, records, generated_at=stamp)
    return record


def apply_requirements(conn: psycopg.Connection, root: Path = DEFAULT_ROOT) -> int:
    """Escribe los requisitos congelados en `games.requirements`."""

    root = Path(root)
    proposal = load_proposal(root)
    if not is_approved(proposal):
        raise ProposalNotApproved("la lista de juegos no está aprobada")
    target = root / STEAM_REQ_DIR
    records = load_records(root / FUENTES_PATH)
    source = records.get("steam-req")
    if source is None:
        raise ProposalError(
            "falta registrar la fuente steam-req en fuentes.json; "
            "ejecute la descarga antes de aplicar requisitos"
        )
    source_id = _upsert_source(conn, source)
    updated = 0
    for game in proposal["games"]:
        app_id = int(game["steam_app_id"])
        path = target / f"{app_id}.json"
        if not path.is_file():
            raise ProposalError(
                f"falta la respuesta congelada de Steam para appid {app_id}"
            )
        requirements = _requirements_from_response(app_id, path.read_bytes())
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE games SET requirements = %s, source_id = %s "
                "WHERE steam_app_id = %s",
                (json.dumps(requirements), source_id, app_id),
            )
            if cursor.rowcount == 0:
                cursor.execute(
                    "INSERT INTO games (name, steam_app_id, requirements, "
                    "source_id) VALUES (%s, %s, %s, %s)",
                    (
                        str(game["name"]),
                        app_id,
                        json.dumps(requirements),
                        source_id,
                    ),
                )
        updated += 1
    return updated


def _cmd_propose(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    search = None if args.no_search else steam_search
    payload = build_proposal(
        root, limit=args.limit, search=search, max_candidates=args.max_candidates
    )
    path = _write_proposal(payload, root)
    print(
        f"Propuesta escrita en {path} con {len(payload['games'])} juegos "
        f"(estado: {payload['status']})"
    )
    return 0


def _cmd_validate(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    proposal = load_proposal(root)
    validate_proposal(proposal, game_points(root))
    print(
        f"Lista válida: {len(proposal['games'])} juegos, "
        f"aprobada: {is_approved(proposal)}"
    )
    return 0


def _cmd_download(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    result = download_requirements(root)
    print(
        f"Descargados {len(result['downloaded'])} requisitos; "
        f"{len(result['preserved'])} ya estaban congelados en {result['path']}; "
        f"{len(result['removed'])} juegos quitados"
    )
    for item in result["removed"]:
        print(f"  - {item['steam_app_id']} {item['name']}: {item['reason']}")
    return 0


def _cmd_apply(args: argparse.Namespace) -> int:
    if not args.database_url:
        print("falta --database-url o DATABASE_URL", file=sys.stderr)
        return 2
    root = Path(args.root).resolve()
    with psycopg.connect(args.database_url) as conn:
        updated = apply_requirements(conn, root)
    print(f"Requisitos aplicados a {updated} juegos")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Propone la lista de juegos y descarga requisitos de Steam (1.6)."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=DEFAULT_ROOT,
        help="Carpeta datos/ del proyecto (por defecto, la del paquete).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    propose = sub.add_parser("propose", help="Genera datos/juegos.json como propuesta")
    propose.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    propose.add_argument(
        "--max-candidates",
        type=int,
        default=None,
        help="Limita cuántos nombres de la fuente se consultan en Steam.",
    )
    propose.add_argument(
        "--no-search",
        action="store_true",
        help="No consulta Steam; conserva solo los appid ya confirmados.",
    )
    propose.set_defaults(handler=_cmd_propose)

    validate = sub.add_parser("validate", help="Valida la lista y sus appid")
    validate.set_defaults(handler=_cmd_validate)

    download = sub.add_parser(
        "download", help="Descarga requisitos si la lista está aprobada"
    )
    download.set_defaults(handler=_cmd_download)

    apply = sub.add_parser("apply", help="Escribe los requisitos congelados en la base")
    apply.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL"),
        help="Cadena de conexión de PostgreSQL (o DATABASE_URL).",
    )
    apply.set_defaults(handler=_cmd_apply)

    args = parser.parse_args(argv)
    try:
        return args.handler(args)
    except ProposalError as error:
        print(f"Bloqueo: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
