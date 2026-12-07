"""Adquisición y congelado de las fuentes del spec 1.1.

La lista de fuentes es cerrada. `specs-tpu` está bloqueada y `fps-gpucheck` es
de descarga manual: este proceso nunca las descarga.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
CONGELADO_NAME = "congelado"
FUENTES_NAME = "fuentes.json"
USER_AGENT = "pc-builder-datos/0.1 (spec 1.1)"
DOWNLOAD_TIMEOUT = 120
DOWNLOAD_ATTEMPTS = 3

PCPART_COMMIT = "c52a04ca9465c83997ed335f7767b09a2005dd26"
PCPART_APPROVED_HASH = (
    "c511079ee1bf8bed322471dcb9254123bb151a316512f4e204313d598053ee55"
)
PCPART_AUTHORIZATION = "solo académico, no comercial"
PCPART_CITATION = (
    "Dataset público de GitHub (docyx/pc-part-dataset), extraído de PCPartPicker"
)
GPUCHECK_APPROVED_HASH = (
    "538b3f27bd81e5eb88709f124904fffc154a15b63b43cb4cc0887b6896908e8f"
)
GPUCHECK_AUTHORIZATION = "solo académico, no comercial"
GPUCHECK_CITATION = (
    "Dataset de Kaggle (baraazaid/gpus-fps-on-games), extraído de gpucheck.com"
)
OPENML_METADATA_44992 = "https://www.openml.org/api/v1/json/data/44992"
OPENML_METADATA_42737 = "https://www.openml.org/api/v1/json/data/42737"
BLENDER_QUERY_URL = (
    "https://opendata.blender.org/benchmarks/query/"
    "?group_by=device_name&group_by=compute_type"
    "&blender_version=5.3.0&response_type=datatables"
)
KAGGLE_URL = "https://www.kaggle.com/datasets/baraazaid/gpus-fps-on-games"
SPECS_TPU_URL = "https://huggingface.co/datasets/Jr23xd23/gpu-database"
DATE_DIR_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}(?:-\d{6})?$")


@dataclass(frozen=True)
class Approval:
    """Autorización explícita del usuario para una huella concreta.

    No verifica la licencia: solo autoriza la carga de esa copia exacta. Una
    copia con otra huella no hereda esta autorización.
    """

    fingerprint: str
    state: str
    authorization: str
    cita_informe: str | None = None
    approved_for_load: bool = True


@dataclass(frozen=True)
class SourceDef:
    """Definición cerrada de una fuente del spec 1.1."""

    id: str
    name: str
    source_url: str
    format: str
    license: str
    license_verification: str
    license_obligations: tuple[str, ...]
    mode: str  # download | manual | blocked
    commit: str | None = None
    version: str | None = None
    license_detail: str | None = None
    license_url: str | None = None
    notes: str | None = None
    approved_for_load: bool = False
    blocked_reason: str | None = None
    approval: Approval | None = None


SOURCES: tuple[SourceDef, ...] = (
    SourceDef(
        id="pcpart",
        name="docyx/pc-part-dataset",
        source_url="https://github.com/docyx/pc-part-dataset",
        format="JSON, JSONL, CSV",
        license="MIT (código); datos sin_verificar",
        license_verification="partial",
        license_obligations=(
            "incluir el aviso de copyright y el permiso de la licencia MIT",
            "uso solo académico, no comercial",
        ),
        mode="download",
        commit=PCPART_COMMIT,
        version="2025-07-23",
        license_detail=(
            "El scraper del repositorio declara MIT; los datos se obtuvieron de "
            "PCPartPicker y quedan sujetos a sus términos propios, que restringen "
            "la recolección. Aprobados solo para uso académico, no comercial."
        ),
        license_url=(
            "https://github.com/docyx/pc-part-dataset/blob/"
            f"{PCPART_COMMIT}/LICENSE"
        ),
        notes=(
            "Desactualizado desde mayo de 2024. Se copia data/ y los documentos "
            "del repositorio. No se ejecuta el scraper."
        ),
        approved_for_load=False,
        approval=Approval(
            fingerprint=PCPART_APPROVED_HASH,
            state="aprobada_academico",
            authorization=PCPART_AUTHORIZATION,
            cita_informe=PCPART_CITATION,
        ),
    ),
    SourceDef(
        id="fps-openml",
        name="fps_benchmark (Sven Peeters)",
        source_url=(
            "https://data.openml.org/datasets/0004/44992/dataset_44992.pq"
        ),
        format="Parquet",
        license="CC BY",
        license_verification="verified",
        license_obligations=(
            "citar al autor",
            "indicar la licencia CC BY",
            "indicar cambios si se modifican los datos",
        ),
        mode="download",
        version="2",
        license_detail="OpenML dataset 44992 (fps_benchmark), versión 2, declara CC BY.",
        license_url="https://www.openml.org/d/44992",
        notes=(
            "Las fuentes internas del dataset se documentan en "
            "fuentes_internas.json."
        ),
        approved_for_load=True,
    ),
    SourceDef(
        id="fps-gpucheck",
        name="GPUs FPS Benchmarks",
        source_url=KAGGLE_URL,
        format="JSON",
        license="CC0 (declarada en Kaggle); términos sin verificar",
        license_verification="unverified",
        license_obligations=(
            "uso solo académico, no comercial",
            "citar la fuente Kaggle y procedencia gpucheck.com",
        ),
        mode="manual",
        license_detail=(
            "Kaggle declara CC0: Public Domain. Los datos provienen de "
            "gpucheck.com; los términos de ese origen no se verificaron. "
            "Aprobados solo para uso académico, no comercial."
        ),
        license_url=KAGGLE_URL,
        notes=(
            "Descarga manual: el usuario deja el archivo en "
            "datos/congelado/fps-gpucheck/. El proceso registra fecha y hash. "
            "Procedencia: gpucheck.com."
        ),
        approved_for_load=False,
        approval=Approval(
            fingerprint=GPUCHECK_APPROVED_HASH,
            state="aprobada_academico",
            authorization=GPUCHECK_AUTHORIZATION,
            cita_informe=GPUCHECK_CITATION,
        ),
    ),
    SourceDef(
        id="perf-blender",
        name="Blender Open Data",
        source_url=BLENDER_QUERY_URL,
        format="JSON",
        license="CC0",
        license_verification="verified",
        license_obligations=("sin obligaciones de atribución",),
        mode="download",
        version="Blender 5.3.0",
        license_detail=(
            "La página de descarga de Blender Open Data declara CC0 - Creative "
            "Commons Zero."
        ),
        license_url="https://opendata.blender.org/download/",
        notes=(
            "JSON agregado de la página Search Data (response_type=datatables), "
            "agrupado por device_name y compute_type para Blender 5.3.0."
        ),
        approved_for_load=True,
    ),
    SourceDef(
        id="specs-tpu",
        name="Jr23xd23/gpu-database (espejo de TechPowerUp)",
        source_url=SPECS_TPU_URL,
        format="Según lo publicado",
        license="sin_verificar",
        license_verification="unverified",
        license_obligations=(
            "no usar hasta que el usuario confirme la licencia comercial",
        ),
        mode="blocked",
        license_detail=(
            "Origen con licencia comercial. El spec 1.1 bloquea esta fuente "
            "hasta que el usuario decida."
        ),
        notes="No se descarga.",
        approved_for_load=False,
        blocked_reason=(
            "Bloqueada por licencia comercial sin confirmar (spec 1.1)."
        ),
    ),
)

SOURCE_BY_ID = {source.id: source for source in SOURCES}

Fetcher = Callable[[str, Path], None]
GitRunner = Callable[[Sequence[str], Path], str]
Clock = Callable[[], datetime]
TextReader = Callable[[str], str]

STATE_LABELS = {
    "congelada": "congelada",
    "pendiente_manual": "pendiente de descarga manual",
    "pendiente": "pendiente",
    "bloqueada": "bloqueada",
    "aprobada_academico": "aprobada (solo académico, no comercial)",
    "error": "error",
}


def get_source(source_id: str) -> SourceDef:
    """Devuelve la definición de una fuente de la lista cerrada."""

    try:
        return SOURCE_BY_ID[source_id]
    except KeyError as error:
        raise KeyError(f"Fuente no listada en el spec 1.1: {source_id}") from error


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def isoformat(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def sha256_file(path: Path) -> str:
    """SHA-256 del contenido de un archivo."""

    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def remove_tree(path: Path) -> None:
    """Borra un árbol incluso si Git dejó archivos de solo lectura."""

    def handle_error(func, target, error) -> None:  # noqa: ANN001
        try:
            os.chmod(target, 0o700)
            func(target)
        except OSError:
            raise error

    shutil.rmtree(path, onexc=handle_error)


def _sha256_entries(root: Path, files: Sequence[Path]) -> str:
    """SHA-256 determinista de un conjunto de archivos bajo `root`."""

    digest = hashlib.sha256()
    for path in sorted(files):
        relative = path.relative_to(root).as_posix()
        digest.update(relative.encode("utf-8"))
        digest.update(b"\0")
        digest.update(bytes.fromhex(sha256_file(path)))
        digest.update(b"\0")
    return digest.hexdigest()


def sha256_tree(root: Path) -> str:
    """SHA-256 determinista de un árbol de archivos."""

    return _sha256_entries(
        root, [item for item in root.rglob("*") if item.is_file()]
    )


def _manual_root_files(target: Path) -> list[Path]:
    """Archivos del área manual, sin contar las copias con fecha."""

    files: list[Path] = []
    for item in target.rglob("*"):
        if not item.is_file():
            continue
        parts = item.relative_to(target).parts[:-1]
        if any(DATE_DIR_PATTERN.match(part) for part in parts):
            continue
        files.append(item)
    return files


def _manual_root_hash(target: Path) -> str | None:
    """Hash únicamente del contenido dejado por el usuario en la raíz."""

    files = _manual_root_files(target)
    if not files:
        return None
    return _sha256_entries(target, files)


def _manual_dated_copies(source_id: str, target: Path) -> list[Path]:
    """Copias fechadas presentes en la carpeta de una fuente manual."""

    if not target.is_dir():
        return []
    copies = [
        item
        for item in target.iterdir()
        if item.is_dir()
        and DATE_DIR_PATTERN.match(item.name)
        and copy_has_payload(source_id, item)
    ]
    return sorted(copies, key=lambda item: item.name, reverse=True)


def _copy_digest(source_id: str, path: Path) -> str | None:
    """Hash de una copia congelada, o None si no se puede leer."""

    try:
        digest, _ = hash_copy(source_id, path)
    except (OSError, RuntimeError):
        return None
    return digest


def hash_copy(source_id: str, path: Path) -> tuple[str, str]:
    """Calcula el hash de una copia congelada sin leer la fuente remota."""

    if source_id == "pcpart":
        return sha256_tree(path), "tree"
    if source_id == "fps-openml":
        return sha256_file(path / "dataset_44992.pq"), "dataset_44992.pq"
    if source_id == "perf-blender":
        return sha256_file(path / "benchmarks-query.json"), "benchmarks-query.json"
    if source_id == "fps-gpucheck":
        return sha256_tree(path), "tree"
    raise RuntimeError(f"Fuente sin regla de hash: {source_id}")


def copy_has_payload(source_id: str, path: Path) -> bool:
    """Indica si una carpeta contiene la copia útil de una fuente."""

    if not path.is_dir():
        return False
    if source_id == "pcpart":
        return (path / "data").is_dir()
    if source_id == "fps-openml":
        return (path / "dataset_44992.pq").is_file()
    if source_id == "perf-blender":
        return (path / "benchmarks-query.json").is_file()
    return any(item.is_file() for item in path.rglob("*"))


def copy_timestamp(path: Path) -> str | None:
    """Fecha del archivo más reciente de una copia congelada."""

    files = [item for item in path.rglob("*") if item.is_file()]
    if not files:
        return None
    newest = max(files, key=lambda item: item.stat().st_mtime)
    modified = datetime.fromtimestamp(newest.stat().st_mtime, tz=timezone.utc)
    return isoformat(modified.replace(microsecond=0))


def find_existing_copy(
    source: SourceDef, target: Path, root: Path, previous: dict | None
) -> Path | None:
    """Devuelve la copia ya congelada, si existe, sin tocar la red."""

    if previous:
        relative = previous.get("path")
        if isinstance(relative, str):
            candidate = root / relative
            if copy_has_payload(source.id, candidate):
                return candidate

    if copy_has_payload(source.id, target):
        return target

    if target.is_dir():
        dated = sorted(
            (
                item
                for item in target.iterdir()
                if item.is_dir() and DATE_DIR_PATTERN.match(item.name)
            ),
            key=lambda item: item.name,
            reverse=True,
        )
        for candidate in dated:
            if copy_has_payload(source.id, candidate):
                return candidate
    return None


def dated_destination(target: Path, now: datetime) -> Path:
    """Carpeta con fecha para una actualización explícita."""

    stamp = now.astimezone(timezone.utc).strftime("%Y-%m-%d")
    destination = target / stamp
    if destination.exists():
        destination = target / f"{stamp}-{now.astimezone(timezone.utc):%H%M%S}"
    suffix = 2
    while destination.exists():
        destination = target / f"{stamp}-{suffix}"
        suffix += 1
    return destination


def load_records(path: Path) -> dict[str, dict]:
    """Lee los registros previos de fuentes.json para conservar su historia."""

    if not path.is_file():
        return {}
    payload = json.loads(path.read_text(encoding="utf-8"))
    sources = payload.get("sources", [])
    if not isinstance(sources, list):
        raise RuntimeError("fuentes.json no tiene una lista de sources.")
    return {
        record["id"]: record
        for record in sources
        if isinstance(record, dict) and isinstance(record.get("id"), str)
    }


def _preserved_error(previous: dict, reason: str) -> dict:
    """Devuelve el registro previo intacto, solo con estado de error."""

    record = copy.deepcopy(previous)
    record["state"] = "error"
    record["reason"] = reason
    return record


def _effective_records(
    previous: dict[str, dict], records: Sequence[dict]
) -> list[dict]:
    """Sustituye errores de discrepancia por el registro previo intacto.

    Un error de discrepancia no debe modificar `fuentes.json`: el registro
    conserva el hash esperado y el resto de sus campos.
    """

    effective: list[dict] = []
    for record in records:
        prior = previous.get(record.get("id"))
        if prior is not None and record.get("state") == "error":
            if {
                key: value
                for key, value in record.items()
                if key not in {"state", "reason"}
            } == {
                key: value
                for key, value in prior.items()
                if key not in {"state", "reason"}
            }:
                effective.append(prior)
                continue
        effective.append(record)
    return effective


def _records_need_write(
    previous: dict[str, dict], records: Sequence[dict]
) -> bool:
    """Indica si hay cambios reales que justifiquen reescribir fuentes.json."""

    if not previous:
        return True
    effective = _effective_records(previous, records)
    if set(previous) != {record.get("id") for record in effective}:
        return True
    return any(
        record != previous.get(record.get("id")) for record in effective
    )


def _preserve_external_records(
    previous: dict[str, dict], records: Sequence[dict]
) -> list[dict]:
    """Conserva fuentes registradas por otros specs (p. ej. `steam-req`).

    La lista cerrada de 1.1 no incluye las fuentes que agrega 1.6; regenerar
    `fuentes.json` no debe borrar sus registros.
    """

    known = {record.get("id") for record in records}
    preserved = list(records)
    preserved.extend(
        record
        for source_id, record in previous.items()
        if source_id not in known
    )
    return preserved


def install_new(staging: Path, destination: Path) -> None:
    """Instala una copia nueva sin borrar ninguna copia anterior."""

    if destination.exists():
        if any(destination.iterdir()):
            raise RuntimeError(f"La copia congelada ya existe: {destination}")
        destination.rmdir()
    destination.parent.mkdir(parents=True, exist_ok=True)
    staging.rename(destination)


def fetch_url(url: str, destination: Path) -> None:
    """Descarga una URL con la librería estándar y reintentos acotados."""

    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    last_error: Exception | None = None
    for attempt in range(DOWNLOAD_ATTEMPTS):
        try:
            with urllib.request.urlopen(
                request, timeout=DOWNLOAD_TIMEOUT
            ) as response, destination.open("wb") as handle:
                shutil.copyfileobj(response, handle)
            return
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            last_error = error
            if attempt + 1 < DOWNLOAD_ATTEMPTS:
                time.sleep(2**attempt)
    raise RuntimeError(f"No se pudo descargar {url}: {last_error}") from last_error


def read_url_text(url: str) -> str:
    """Lee el HTML de una página para registrar su licencia visible."""

    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read(2_000_000).decode("utf-8", errors="replace")


def detect_kaggle_license(
    url: str, *, reader: TextReader = read_url_text
) -> str | None:
    """Extrae la licencia declarada en los metadatos estructurados de Kaggle."""

    try:
        page = reader(url)
    except (urllib.error.URLError, TimeoutError, OSError):
        return None
    match = re.search(
        r'"license"\s*:\s*\{[^}]*?"name"\s*:\s*"([^"]+)"', page
    )
    return match.group(1) if match else None


def run_git(args: Sequence[str], cwd: Path) -> str:
    """Ejecuta git sin interacción y devuelve la salida estándar."""

    completed = subprocess.run(
        ["git", *args],
        cwd=cwd,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return completed.stdout


def _base_record(
    source: SourceDef, target: Path, root: Path, registered_at: str
) -> dict:
    if source.mode == "blocked":
        state = "bloqueada"
    elif source.mode == "manual":
        state = "pendiente_manual"
    else:
        state = "pendiente"

    return {
        "id": source.id,
        "name": source.name,
        "state": state,
        "registered_at": registered_at,
        "downloaded_at": None,
        "source_url": source.source_url,
        "format": source.format,
        "license": source.license,
        "license_verification": source.license_verification,
        "license_obligations": list(source.license_obligations),
        "license_detail": source.license_detail,
        "license_url": source.license_url,
        "license_observed": None,
        "license_observed_url": None,
        "approved_for_load": source.approved_for_load,
        "hash": None,
        "hash_algorithm": "sha256",
        "hash_scope": None,
        "path": target.relative_to(root).as_posix(),
        "commit": source.commit,
        "version": source.version,
        "notes": source.notes,
        "reason": source.blocked_reason,
    }


def _apply_approval(
    record: dict,
    source: SourceDef,
    digest: str | None,
    previous: dict | None,
) -> dict:
    """Autoriza solo la huella aprobada explícitamente por el usuario.

    Una versión con otra huella queda sin aprobar y exige una nueva
    autorización. La licencia no cambia: la autorización académica no convierte
    los términos del origen en una licencia verificada.
    """

    if record.get("state") != "congelada":
        return record

    approval = source.approval
    if approval is not None and digest == approval.fingerprint:
        record["state"] = approval.state
        record["approved_for_load"] = approval.approved_for_load
        record["authorization"] = approval.authorization
        if approval.cita_informe is not None:
            record["cita_informe"] = approval.cita_informe
        return record

    if (
        digest is not None
        and previous is not None
        and previous.get("hash") == digest
        and previous.get("approved_for_load") is True
        and previous.get("authorization")
    ):
        record["state"] = previous.get("state") or record["state"]
        record["approved_for_load"] = True
        record["authorization"] = previous["authorization"]
        if previous.get("cita_informe") is not None:
            record["cita_informe"] = previous["cita_informe"]
    return record


def describe_source(
    source: SourceDef | str,
    root: Path = DEFAULT_ROOT,
    *,
    now: Clock = utc_now,
) -> dict:
    """Devuelve el registro base de una fuente, sin descargarla."""

    definition = get_source(source) if isinstance(source, str) else source
    root_path = Path(root)
    target = root_path / CONGELADO_NAME / definition.id
    return _base_record(definition, target, root_path, isoformat(now()))


def _acquire_pcpart(
    source: SourceDef, staging: Path, *, git_runner: GitRunner
) -> None:
    if source.commit is None:
        raise RuntimeError("pcpart no tiene commit fijado en el spec 1.1.")

    repo = staging / "_repo"
    repo.mkdir()
    git_runner(["init", "--quiet"], repo)
    git_runner(["remote", "add", "origin", source.source_url], repo)
    git_runner(["fetch", "--quiet", "--depth", "1", "origin", source.commit], repo)
    git_runner(["checkout", "--quiet", "--detach", "FETCH_HEAD"], repo)
    head = git_runner(["rev-parse", "HEAD"], repo).strip()
    if head != source.commit:
        raise RuntimeError(
            f"pcpart quedó en {head or 'sin commit'}, se esperaba {source.commit}."
        )

    shutil.copytree(repo / "data", staging / "data")
    for name in ("LICENSE", "README.md", "API.md"):
        origin = repo / name
        if origin.is_file():
            shutil.copy2(origin, staging / name)
    remove_tree(repo)


def _extract_original_source(description: str) -> str | None:
    match = re.search(r"\*\*Source\*\*:\s*(.+)", description)
    return match.group(1).strip() if match else None


def _acquire_fps_openml(
    source: SourceDef, staging: Path, fetch: Fetcher
) -> None:
    dataset = staging / "dataset_44992.pq"
    fetch(source.source_url, dataset)

    metadata: dict[str, dict] = {}
    for url, name in (
        (OPENML_METADATA_44992, "metadata_44992.json"),
        (OPENML_METADATA_42737, "metadata_42737.json"),
    ):
        destination = staging / name
        fetch(url, destination)
        metadata[name] = json.loads(destination.read_text(encoding="utf-8"))

    current = metadata["metadata_44992.json"]["data_set_description"]
    original = metadata["metadata_42737.json"]["data_set_description"]
    internal_sources = {
        "dataset": current.get("name"),
        "openml_id": int(current.get("id", 44992)),
        "version": current.get("version"),
        "license": current.get("licence"),
        "citation": current.get("citation"),
        "original_dataset": {
            "openml_id": int(original.get("id", 42737)),
            "name": original.get("name"),
            "source": _extract_original_source(original.get("description", "")),
            "citation": original.get("citation"),
        },
        "filter": (
            "La descripción de la versión 2 indica que solo conserva las filas "
            "con Dataset = 'fps-benchmark' y elimina la columna Dataset."
        ),
        "verification": (
            "La columna Dataset no está en el Parquet congelado; el origen por "
            "fila no se puede verificar desde el archivo."
        ),
    }
    (staging / "fuentes_internas.json").write_text(
        json.dumps(internal_sources, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _acquire_perf_blender(
    source: SourceDef, staging: Path, fetch: Fetcher
) -> None:
    destination = staging / "benchmarks-query.json"
    fetch(source.source_url, destination)
    payload = json.loads(destination.read_text(encoding="utf-8"))
    if "columns" not in payload or "rows" not in payload:
        raise RuntimeError(
            "La respuesta de Search Data no tiene el formato esperado "
            "(columns/rows)."
        )


def _acquire_manual(
    source: SourceDef,
    target: Path,
    root: Path,
    record: dict,
    previous: dict | None,
    *,
    update: bool,
    license_reader: TextReader,
    now: Clock,
) -> dict:
    if not target.is_dir():
        target.mkdir(parents=True, exist_ok=True)
    files = [item for item in target.rglob("*") if item.is_file()]
    if not files:
        record["reason"] = (
            "Descarga manual pendiente: el usuario debe dejar el archivo en "
            f"{target.relative_to(root).as_posix()}/."
        )
        return record

    previous_hash = previous.get("hash") if previous else None
    root_hash = _manual_root_hash(target)
    dated_copies = _manual_dated_copies(source.id, target)
    dated_hashes = {
        candidate: _copy_digest(source.id, candidate)
        for candidate in dated_copies
    }

    preserved: Path | None = None
    if previous_hash:
        if root_hash == previous_hash:
            preserved = target
        else:
            preserved = next(
                (
                    candidate
                    for candidate in dated_copies
                    if dated_hashes[candidate] == previous_hash
                ),
                None,
            )

    same_copy = False
    if previous_hash:
        if preserved is None:
            if update:
                reason = (
                    "La copia manual anterior ya fue modificada y no se "
                    "conserva; no se aceptó el hash nuevo. Restaure la copia "
                    "anterior y coloque la nueva versión en una carpeta con "
                    "fecha."
                )
            else:
                reason = (
                    "El hash de la copia manual no coincide con fuentes.json; "
                    "no se modificó el archivo. Para actualizar, restaure la "
                    "copia anterior y coloque la nueva versión en una carpeta "
                    "con fecha, luego use --update."
                )
            return _preserved_error(previous, reason)

        if not update:
            copy_path = preserved
            digest = previous_hash
            downloaded_at = (
                record.get("downloaded_at") or copy_timestamp(copy_path)
            )
            same_copy = True
        else:
            newer_copies = (
                dated_copies
                if preserved == target
                else dated_copies[: dated_copies.index(preserved)]
            )
            new_copies = [
                candidate
                for candidate in newer_copies
                if dated_hashes[candidate] is not None
                and dated_hashes[candidate] != previous_hash
            ]
            if len(new_copies) != 1:
                reason = (
                    "No hay una copia nueva fechada para actualizar; coloque "
                    "la nueva versión en una sola carpeta con fecha."
                    if not new_copies
                    else "Hay más de una copia nueva fechada; deje una sola "
                    "carpeta con fecha para actualizar."
                )
                return _preserved_error(previous, reason)
            copy_path = new_copies[0]
            digest = dated_hashes[copy_path] or sha256_tree(copy_path)
            downloaded_at = copy_timestamp(copy_path) or isoformat(now())
    else:
        if root_hash is not None:
            copy_path = target
            digest = root_hash
        elif dated_copies:
            copy_path = next(
                (
                    candidate
                    for candidate in dated_copies
                    if dated_hashes[candidate] is not None
                ),
                dated_copies[0],
            )
            digest = dated_hashes[copy_path] or sha256_tree(copy_path)
        else:
            copy_path = target
            digest = sha256_tree(target)
        downloaded_at = copy_timestamp(copy_path) or isoformat(now())

    observed = record.get("license_observed")
    if source.id == "fps-gpucheck" and not observed and not same_copy:
        observed = detect_kaggle_license(
            source.source_url, reader=license_reader
        )
        if observed:
            record["license_observed"] = observed
            record["license_observed_url"] = source.source_url

    record.update(
        state="congelada",
        downloaded_at=downloaded_at,
        hash=digest,
        hash_scope="tree",
        path=copy_path.relative_to(root).as_posix(),
        reason=None,
    )
    return record


def acquire_source(
    source: SourceDef | str,
    root: Path = DEFAULT_ROOT,
    *,
    fetch: Fetcher = fetch_url,
    git_runner: GitRunner = run_git,
    license_reader: TextReader = read_url_text,
    now: Clock = utc_now,
    update: bool = False,
    previous: dict | None = None,
) -> dict:
    """Congela una fuente y devuelve su registro.

    Si la copia ya existe, solo se verifica su hash: no se descarga ni se
    modifica. Las fuentes bloqueadas no se tocan. Las manuales solo se
    registran si el usuario ya dejó el archivo.
    """

    definition = get_source(source) if isinstance(source, str) else source
    root_path = Path(root)
    congelado = root_path / CONGELADO_NAME
    congelado.mkdir(parents=True, exist_ok=True)
    target = congelado / definition.id
    run_at = isoformat(now())
    record = _base_record(definition, target, root_path, run_at)

    if previous is None:
        previous = load_records(root_path / FUENTES_NAME).get(definition.id)
    if previous:
        record["registered_at"] = previous.get("registered_at") or run_at
        record["downloaded_at"] = previous.get("downloaded_at")
        for key in ("license_observed", "license_observed_url"):
            if previous.get(key) is not None:
                record[key] = previous[key]

    if definition.mode == "blocked":
        return record
    if definition.mode == "manual":
        result = _acquire_manual(
            definition,
            target,
            root_path,
            record,
            previous,
            update=update,
            license_reader=license_reader,
            now=now,
        )
        return _apply_approval(result, definition, result.get("hash"), previous)

    existing = find_existing_copy(definition, target, root_path, previous)
    if (
        existing is None
        and definition.id == "perf-blender"
        and previous
        and previous.get("hash")
        and not update
    ):
        return _preserved_error(
            previous,
            "La copia congelada de perf-blender es la única recuperable y "
            "no está. Use --update para descargar una versión nueva.",
        )
    if existing is not None and not update:
        digest, scope = hash_copy(definition.id, existing)
        previous_hash = previous.get("hash") if previous else None
        if previous_hash and previous_hash != digest:
            return _preserved_error(
                previous,
                "El hash de la copia congelada no coincide con fuentes.json; "
                "no se descargó ni modificó. Use --update para reemplazarla.",
            )
        record.update(
            state="congelada",
            downloaded_at=record.get("downloaded_at") or copy_timestamp(existing),
            hash=digest,
            hash_scope=scope,
            path=existing.relative_to(root_path).as_posix(),
            reason=None,
        )
        return _apply_approval(record, definition, digest, previous)

    staging = Path(tempfile.mkdtemp(prefix=f".{definition.id}-", dir=congelado))
    try:
        if definition.id == "pcpart":
            _acquire_pcpart(definition, staging, git_runner=git_runner)
        elif definition.id == "fps-openml":
            _acquire_fps_openml(definition, staging, fetch)
        elif definition.id == "perf-blender":
            _acquire_perf_blender(definition, staging, fetch)
        else:
            raise RuntimeError(f"Fuente sin implementar: {definition.id}")

        digest, scope = hash_copy(definition.id, staging)
        previous_hash = previous.get("hash") if previous else None
        if previous_hash and digest != previous_hash and not update:
            remove_tree(staging)
            return _preserved_error(
                previous,
                "La descarga no coincide con el hash de fuentes.json; no se "
                "instaló ni modificó ninguna copia. Use --update para "
                "reemplazarla.",
            )
        destination = (
            dated_destination(target, now())
            if update or existing is not None
            else target
        )
        install_new(staging, destination)
    except Exception:
        try:
            remove_tree(staging)
        except OSError:
            pass
        raise

    record.update(
        state="congelada",
        downloaded_at=run_at,
        hash=digest,
        hash_scope=scope,
        path=destination.relative_to(root_path).as_posix(),
        reason=None,
    )
    return _apply_approval(record, definition, digest, previous)


def acquire_all(
    root: Path = DEFAULT_ROOT,
    *,
    fetch: Fetcher = fetch_url,
    git_runner: GitRunner = run_git,
    license_reader: TextReader = read_url_text,
    now: Clock = utc_now,
    sources: Sequence[SourceDef] = SOURCES,
    updates: Collection[str] = (),
    update_all: bool = False,
) -> list[dict]:
    """Congela todas las fuentes de la lista cerrada, sin abortar por una."""

    root_path = Path(root)
    previous_records = load_records(root_path / FUENTES_NAME)
    records: list[dict] = []
    for source in sources:
        try:
            records.append(
                acquire_source(
                    source,
                    root_path,
                    fetch=fetch,
                    git_runner=git_runner,
                    license_reader=license_reader,
                    now=now,
                    update=update_all or source.id in updates,
                    previous=previous_records.get(source.id),
                )
            )
        except Exception as error:  # noqa: BLE001 - se registra por fuente
            prior = previous_records.get(source.id)
            if prior is not None:
                record = _preserved_error(prior, str(error))
            else:
                record = describe_source(source, root_path, now=now)
                record.update(state="error", reason=str(error))
            records.append(record)
    return records


def write_fuentes_json(
    path: Path, records: Sequence[dict], *, generated_at: str | None = None
) -> dict:
    """Escribe fuentes.json y devuelve el objeto serializado."""

    payload = {
        "generated_at": generated_at or isoformat(utc_now()),
        "sources": list(records),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return payload


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Descarga y congela las fuentes del spec 1.1."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=DEFAULT_ROOT,
        help="Carpeta datos/ del proyecto (por defecto, la del paquete).",
    )
    parser.add_argument(
        "--update",
        action="append",
        default=[],
        metavar="ID",
        help=(
            "Actualiza una fuente y conserva la copia anterior en una carpeta "
            "con fecha. Repetir la opción para varias fuentes."
        ),
    )
    parser.add_argument(
        "--update-all",
        action="store_true",
        help="Actualiza todas las fuentes descargables (no las manuales ni las bloqueadas).",
    )
    args = parser.parse_args(argv)
    root = args.root.resolve()

    known = {source.id for source in SOURCES}
    unknown = sorted(set(args.update) - known)
    if unknown:
        parser.error(f"Fuente no listada en el spec 1.1: {', '.join(unknown)}")

    previous_records = load_records(root / FUENTES_NAME)
    records = acquire_all(
        root, updates=set(args.update), update_all=args.update_all
    )
    if _records_need_write(previous_records, records):
        write_fuentes_json(
            root / FUENTES_NAME,
            _preserve_external_records(
                previous_records, _effective_records(previous_records, records)
            ),
        )

    for record in records:
        label = STATE_LABELS.get(record["state"], record["state"])
        detail = f" ({record['reason']})" if record.get("reason") else ""
        print(f"{record['id']}: {label}{detail}")

    return 1 if any(record["state"] == "error" for record in records) else 0


if __name__ == "__main__":
    raise SystemExit(main())
