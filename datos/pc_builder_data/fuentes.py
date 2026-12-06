"""Adquisición y congelado de las fuentes del spec 1.1.

La lista de fuentes es cerrada. `specs-tpu` está bloqueada y `fps-gpucheck` es
de descarga manual: este proceso nunca las descarga.
"""

from __future__ import annotations

import argparse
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
from collections.abc import Callable, Sequence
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
OPENML_METADATA_44992 = "https://www.openml.org/api/v1/json/data/44992"
OPENML_METADATA_42737 = "https://www.openml.org/api/v1/json/data/42737"
BLENDER_QUERY_URL = (
    "https://opendata.blender.org/benchmarks/query/"
    "?group_by=device_name&group_by=compute_type"
    "&blender_version=5.3.0&response_type=datatables"
)
KAGGLE_URL = "https://www.kaggle.com/datasets/baraazaid/gpus-fps-on-games"
SPECS_TPU_URL = "https://huggingface.co/datasets/Jr23xd23/gpu-database"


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
        ),
        mode="download",
        commit=PCPART_COMMIT,
        version="2025-07-23",
        license_detail=(
            "El repositorio declara MIT para el código. El README indica que los "
            "datos se obtuvieron de PCPartPicker; los términos de PCPartPicker no "
            "están verificados."
        ),
        license_url=(
            "https://github.com/docyx/pc-part-dataset/blob/"
            f"{PCPART_COMMIT}/LICENSE"
        ),
        notes=(
            "Se copia data/ y los documentos del repositorio. No se ejecuta el "
            "scraper."
        ),
        approved_for_load=False,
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
        license="sin_verificar",
        license_verification="unverified",
        license_obligations=(
            "no cargar hasta que el usuario apruebe la licencia",
        ),
        mode="manual",
        license_detail=(
            "La tabla del spec 1.1 marca la licencia como sin verificar. El "
            "usuario debe descargar el archivo manualmente desde Kaggle."
        ),
        notes=(
            "Descarga manual: el usuario deja el archivo en "
            "datos/congelado/fps-gpucheck/. El proceso registra fecha y hash."
        ),
        approved_for_load=False,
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
    "frozen": "congelada",
    "manual_pending": "pendiente de descarga manual",
    "pending": "pendiente",
    "blocked": "bloqueada",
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


def sha256_tree(root: Path) -> str:
    """SHA-256 determinista de un árbol de archivos."""

    digest = hashlib.sha256()
    for path in sorted(item for item in root.rglob("*") if item.is_file()):
        relative = path.relative_to(root).as_posix()
        digest.update(relative.encode("utf-8"))
        digest.update(b"\0")
        digest.update(bytes.fromhex(sha256_file(path)))
        digest.update(b"\0")
    return digest.hexdigest()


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
        state = "blocked"
    elif source.mode == "manual":
        state = "manual_pending"
    else:
        state = "pending"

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


def _hash_staging(source_id: str, staging: Path) -> tuple[str, str]:
    if source_id == "pcpart":
        return sha256_tree(staging), "tree"
    if source_id == "fps-openml":
        return sha256_file(staging / "dataset_44992.pq"), "dataset_44992.pq"
    if source_id == "perf-blender":
        return sha256_file(staging / "benchmarks-query.json"), "benchmarks-query.json"
    raise RuntimeError(f"Fuente sin regla de hash: {source_id}")


def _install(staging: Path, target: Path) -> None:
    if target.exists():
        remove_tree(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    staging.rename(target)


def _acquire_manual(
    source: SourceDef,
    target: Path,
    root: Path,
    record: dict,
    *,
    license_reader: TextReader,
) -> dict:
    target.mkdir(parents=True, exist_ok=True)
    files = [item for item in target.rglob("*") if item.is_file()]
    if not files:
        record["reason"] = (
            "Descarga manual pendiente: el usuario debe dejar el archivo en "
            f"{target.relative_to(root).as_posix()}/."
        )
        return record

    if source.id == "fps-gpucheck":
        observed = detect_kaggle_license(
            source.source_url, reader=license_reader
        )
        if observed:
            record["license_observed"] = observed
            record["license_observed_url"] = source.source_url

    newest = max(files, key=lambda item: item.stat().st_mtime)
    modified = datetime.fromtimestamp(newest.stat().st_mtime, tz=timezone.utc)
    record.update(
        state="frozen",
        downloaded_at=isoformat(modified.replace(microsecond=0)),
        hash=sha256_tree(target),
        hash_scope="tree",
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
) -> dict:
    """Congela una fuente y devuelve su registro.

    Las fuentes bloqueadas no se tocan. Las manuales solo se registran si el
    usuario ya dejó el archivo.
    """

    definition = get_source(source) if isinstance(source, str) else source
    root_path = Path(root)
    congelado = root_path / CONGELADO_NAME
    congelado.mkdir(parents=True, exist_ok=True)
    target = congelado / definition.id
    record = _base_record(definition, target, root_path, isoformat(now()))

    if definition.mode == "blocked":
        return record
    if definition.mode == "manual":
        return _acquire_manual(
            definition,
            target,
            root_path,
            record,
            license_reader=license_reader,
        )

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

        digest, scope = _hash_staging(definition.id, staging)
        _install(staging, target)
    except Exception:
        try:
            remove_tree(staging)
        except OSError:
            pass
        raise

    record.update(
        state="frozen",
        downloaded_at=record["registered_at"],
        hash=digest,
        hash_scope=scope,
        reason=None,
    )
    return record


def acquire_all(
    root: Path = DEFAULT_ROOT,
    *,
    fetch: Fetcher = fetch_url,
    git_runner: GitRunner = run_git,
    license_reader: TextReader = read_url_text,
    now: Clock = utc_now,
    sources: Sequence[SourceDef] = SOURCES,
) -> list[dict]:
    """Congela todas las fuentes de la lista cerrada, sin abortar por una."""

    records: list[dict] = []
    for source in sources:
        try:
            records.append(
                acquire_source(
                    source,
                    root,
                    fetch=fetch,
                    git_runner=git_runner,
                    license_reader=license_reader,
                    now=now,
                )
            )
        except Exception as error:  # noqa: BLE001 - se registra por fuente
            record = describe_source(source, root, now=now)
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
    args = parser.parse_args(argv)
    root = args.root.resolve()

    records = acquire_all(root)
    write_fuentes_json(root / FUENTES_NAME, records)

    for record in records:
        label = STATE_LABELS.get(record["state"], record["state"])
        detail = f" ({record['reason']})" if record.get("reason") else ""
        print(f"{record['id']}: {label}{detail}")

    return 1 if any(record["state"] == "error" for record in records) else 0


if __name__ == "__main__":
    raise SystemExit(main())
