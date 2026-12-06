"""Normalización de nombres de GPU y CPU (spec 1.3).

Construye identidades canónicas a partir de la copia congelada de `pcpart`
(el catálogo de referencia), limpia los nombres de las fuentes que alimentan
1.3 y mide el emparejamiento por fuente. Lo que no se empareja se conserva en
una lista de revisión manual: nunca se descarta en silencio.

Uso:
    uv run python -m pc_builder_data.nombres
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import unicodedata
import zipfile
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pandas as pd
from rapidfuzz import fuzz, process

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
ALIAS_PATH = Path("normalizacion") / "alias.json"
REPORT_PATH = Path("informes") / "1.3-normalizacion.json"
UNMATCHED_PATH = Path("informes") / "1.3-no-emparejados.csv"
ALIAS_CSV_PATH = Path("informes") / "1.3-alias.csv"
FUENTES_PATH = Path("fuentes.json")
CONGELADO = Path("congelado")
FUZZY_THRESHOLD = 95.0
CANDIDATE_FLOOR = 80.0

GPU_CORE_REMOVALS = frozenset(
    {
        "nvidia",
        "amd",
        "ati",
        "intel",
        "apple",
        "matrox",
        "geforce",
        "radeon",
        "arc",
        "rtx",
        "gtx",
        "gts",
        "gt",
        "hd",
        "rx",
        "firepro",
        "firegl",
        "iris",
        "uhd",
    }
)

NOISE_PATTERNS = (
    (re.compile(r"^\s*\d+\s*[xX]\s+"), ""),
    (re.compile(r"^\s*\d+(?:st|nd|rd|th)\s+Gen\s+", re.IGNORECASE), ""),
    (re.compile(r"\bCPU\s*@\s*[\d.]+\s*GHz\b", re.IGNORECASE), ""),
    (re.compile(r"@\s*[\d.]+\s*GHz\b", re.IGNORECASE), ""),
    (re.compile(r"\b\d+-Cores?\s+Processor\b", re.IGNORECASE), ""),
    (
        re.compile(
            r"\b(?:Quad|Six|Eight|Ten|Twelve|Sixteen)-Core\s+Processor\b",
            re.IGNORECASE,
        ),
        "",
    ),
    (re.compile(r"\b\d+-Cores?\b", re.IGNORECASE), ""),
    (re.compile(r"\(\s*tm\s*\)|\(\s*r\s*\)|\(\s*c\s*\)", re.IGNORECASE), ""),
    (re.compile(r"\bwith\s+Max-Q\s+Design\b", re.IGNORECASE), "Max-Q"),
    (re.compile(r"\(\s*GPU\s*-\s*(\d+)\s*cores?\s*\)", re.IGNORECASE), r" \1-Core GPU"),
    (
        re.compile(
            r",\s*(?:\d+\s*(?:-?\s*(?:cores?|threads?)|compute\s+cores?)\b.*"
            r"|(?:cpu\s*)?@?\s*[\d.]+\s*GHz\b.*)$",
            re.IGNORECASE,
        ),
        "",
    ),
)

FUSED_GPU_LINE = re.compile(
    r"\b(rtx|gtx|gts|gt|rx|r9|r7|r5|hd)(\d)", re.IGNORECASE
)
FUSED_GPU_SUFFIX = re.compile(r"(\d)(ti|super|xtx|xt|gre)\b", re.IGNORECASE)


@dataclass(frozen=True)
class AliasTable:
    """Vocabulario de alias cargado desde `normalizacion/alias.json`."""

    version: int
    vendors: Mapping[str, str]
    cpu_brands: Mapping[str, str]
    nvidia_consumer_lines: frozenset[str]
    nvidia_workstation_markers: frozenset[str]
    amd_radeon_lines: frozenset[str]
    amd_non_radeon_lines: frozenset[str]
    board_partners: Mapping[str, str]
    phrase_aliases: tuple[tuple[str, str], ...]
    ambiguous_names: tuple[tuple[str, tuple[str, ...]], ...]
    drop_tokens: frozenset[str]


@dataclass(frozen=True)
class NormalizedName:
    """Resultado de limpiar y normalizar un nombre."""

    raw: str
    cleaned: str
    kind: str
    tokens: tuple[str, ...] = ()
    identity: str | None = None
    key: str | None = None
    vendor: str | None = None
    board_partner: str | None = None
    flags: tuple[str, ...] = ()
    reason: str | None = None


@dataclass(frozen=True)
class CanonicalIndex:
    """Identidades canónicas por tipo, derivadas del catálogo pcpart."""

    kind: str
    by_key: Mapping[str, str]
    keys: tuple[str, ...]
    catalog_names: Mapping[str, tuple[str, ...]]
    collisions: tuple[dict[str, Any], ...] = ()


@dataclass(frozen=True)
class NameRecord:
    """Nombre distinto de una fuente, con su número de apariciones."""

    source: str
    kind: str
    raw: str
    occurrences: int
    board_partner: str | None = None


@dataclass(frozen=True)
class MatchResult:
    """Emparejamiento de un nombre contra el índice canónico."""

    record: NameRecord
    cleaned: str
    normalized_key: str | None
    identity: str | None
    method: str
    score: float | None = None
    candidates: tuple[tuple[str, float], ...] = ()
    reason: str | None = None
    flags: tuple[str, ...] = ()
    board_partner: str | None = None


@dataclass
class Analysis:
    """Informe y filas auxiliares para los CSV de salida."""

    report: dict[str, Any]
    mappings: list[MatchResult] = field(default_factory=list)

    @property
    def unmatched(self) -> list[MatchResult]:
        return [match for match in self.mappings if match.identity is None]


def load_alias_table(root: Path = DEFAULT_ROOT) -> AliasTable:
    """Carga y valida la tabla de alias versionada."""

    payload = json.loads((Path(root) / ALIAS_PATH).read_text(encoding="utf-8"))
    phrases = tuple(
        (str(source).lower(), str(target))
        for source, target in payload.get("phrase_aliases", [])
        if str(source).strip()
    )
    ambiguous = tuple(
        (
            str(phrase).lower(),
            tuple(str(item).lower() for item in qualifiers),
        )
        for phrase, qualifiers in payload.get("ambiguous_names", [])
        if str(phrase).strip()
    )
    return AliasTable(
        version=int(payload.get("version", 0)),
        vendors={str(k).lower(): str(v) for k, v in payload["vendors"].items()},
        cpu_brands={
            str(k).lower(): str(v) for k, v in payload["cpu_brands"].items()
        },
        nvidia_consumer_lines=frozenset(
            str(item).lower() for item in payload["nvidia_consumer_lines"]
        ),
        nvidia_workstation_markers=frozenset(
            str(item).lower() for item in payload["nvidia_workstation_markers"]
        ),
        amd_radeon_lines=frozenset(
            str(item).lower() for item in payload["amd_radeon_lines"]
        ),
        amd_non_radeon_lines=frozenset(
            str(item).lower() for item in payload["amd_non_radeon_lines"]
        ),
        board_partners={
            str(k).lower(): str(v) for k, v in payload["board_partners"].items()
        },
        phrase_aliases=tuple(
            sorted(phrases, key=lambda item: len(item[0].split()), reverse=True)
        ),
        ambiguous_names=ambiguous,
        drop_tokens=frozenset(
            str(item).lower() for item in payload["drop_tokens"]
        ),
    )


def clean_raw(value: str) -> str:
    """Limpia codificación, caracteres invisibles, comillas y espacios."""

    text = unicodedata.normalize("NFKC", str(value))
    for invisible in ("\u200b", "\u200c", "\u200d", "\u200e", "\u200f", "\ufeff"):
        text = text.replace(invisible, "")
    text = "".join(char if char >= " " else " " for char in text)
    text = (
        text.replace("\u2019", "'")
        .replace("\u2018", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u00ae", "")
        .replace("\u2122", "")
        .replace("\u00a9", "")
    )
    return re.sub(r"\s+", " ", text).strip()


def name_key(value: str) -> str:
    """Clave de comparación: mayúsculas y solo letras y dígitos."""

    text = unicodedata.normalize("NFKD", value)
    text = text.encode("ascii", "ignore").decode("ascii")
    text = text.upper().replace("+", " PLUS ")
    return re.sub(r"[^A-Z0-9]+", "", text)


def _digits(value: str) -> tuple[str, ...]:
    return tuple(re.findall(r"\d+", value))


def _suffix(value: str) -> str:
    """Letras finales tras el último dígito: Ti, XT, M, H, K, GB..."""

    match = re.search(r"\d([A-Z0-9]*)$", value)
    return match.group(1) if match else value


def _split_fused_gpu(text: str) -> str:
    """Separa formas pegadas como RTX4070, RX580 o 4070Ti."""

    for _ in range(3):
        updated = FUSED_GPU_LINE.sub(r"\1 \2", text)
        updated = FUSED_GPU_SUFFIX.sub(r"\1 \2", updated)
        if updated == text:
            break
        text = updated
    return text


def _apply_patterns(text: str) -> str:
    for pattern, replacement in NOISE_PATTERNS:
        text = pattern.sub(replacement, text)
    text = text.replace(",", " ")
    return re.sub(r"\s+", " ", text).strip()


def _apply_phrases(text: str, table: AliasTable) -> str:
    for source, target in table.phrase_aliases:
        text = re.sub(
            rf"(?<!\w){re.escape(source)}(?!\w)",
            target,
            text,
            flags=re.IGNORECASE,
        )
    return re.sub(r"\s+", " ", text).strip()


def _drop_tokens(tokens: Iterable[str], table: AliasTable) -> list[str]:
    return [
        token
        for token in tokens
        if token.strip() and token.lower() not in table.drop_tokens
    ]


def _board_partner(tokens: Sequence[str], table: AliasTable) -> tuple[str | None, list[str]]:
    lowered = [token.lower() for token in tokens]
    for size in (2, 1):
        candidate = " ".join(lowered[:size])
        if candidate in table.board_partners:
            return table.board_partners[candidate], list(tokens[size:])
    return None, list(tokens)


def _vendor(tokens: Sequence[str], table: AliasTable) -> str | None:
    if not tokens:
        return None
    return table.vendors.get(tokens[0].lower())


def _flags(tokens: Sequence[str], kind: str, raw: str) -> tuple[str, ...]:
    lowered = {token.lower() for token in tokens}
    flags: list[str] = []
    if "mobile" in lowered or "laptop" in lowered or re.search(
        r"\bmobile\b|\blaptop\b", raw, re.IGNORECASE
    ):
        flags.append("mobile")
    if "max-q" in lowered:
        flags.append("max_q")
    if kind == "gpu" and lowered & {
        "quadro",
        "tesla",
        "nvs",
        "firepro",
        "firegl",
        "pro",
    }:
        flags.append("workstation")
    if kind == "cpu":
        sockets = re.match(r"^\s*(\d+)\s*[xX]\s+", raw)
        if sockets and int(sockets.group(1)) in {2, 4, 8}:
            flags.append("multi_socket")
    return tuple(flags)


def _gpu_tokens(
    tokens: list[str], table: AliasTable
) -> tuple[list[str] | None, str | None, str | None]:
    """Devuelve tokens canónicos, fabricante del chip y motivo de fallo."""

    vendor = _vendor(tokens, table)
    if vendor is None:
        return None, None, "unknown_vendor"

    lowered = [token.lower() for token in tokens]
    if vendor == "NVIDIA":
        if lowered[0] in {"nvidia"}:
            tokens[0] = "NVIDIA"
        elif lowered[0] == "ati":
            tokens[0] = "AMD"
        elif lowered[0] not in {"amd", "intel", "apple", "matrox"}:
            tokens.insert(0, "NVIDIA")
        lowered = [token.lower() for token in tokens]
        if len(tokens) > 1 and lowered[1] in table.nvidia_consumer_lines:
            next_token = lowered[2] if len(tokens) > 2 else ""
            workstation = (
                next_token in table.nvidia_workstation_markers
                or bool(re.fullmatch(r"a\d+", next_token))
                or any(token in {"ada", "generation"} for token in lowered[2:])
            )
            if not workstation:
                tokens.insert(1, "GeForce")
    elif vendor == "AMD":
        if lowered[0] == "ati":
            tokens[0] = "AMD"
            lowered[0] = "amd"
        if lowered[0] not in {"amd"}:
            tokens.insert(0, "AMD")
        lowered = [token.lower() for token in tokens]
        if (
            len(tokens) > 1
            and lowered[1] not in {"radeon"}
            and lowered[1] not in table.amd_non_radeon_lines
            and lowered[1] in table.amd_radeon_lines
        ):
            tokens.insert(1, "Radeon")
    elif vendor == "Intel":
        if lowered[0] != "intel":
            tokens.insert(0, "Intel")
    elif vendor == "Apple":
        if lowered[0] != "apple":
            tokens.insert(0, "Apple")
    elif vendor == "Matrox":
        if lowered[0] != "matrox":
            tokens.insert(0, "Matrox")

    core = [
        token
        for token in tokens
        if token.lower() not in GPU_CORE_REMOVALS and token != "-"
    ]
    if not core:
        return None, vendor, "generic_name"
    return tokens, vendor, None


def _cpu_tokens(
    tokens: list[str], table: AliasTable
) -> tuple[list[str] | None, str | None, str | None]:
    if not tokens:
        return None, None, "generic_name"
    brand = table.cpu_brands.get(tokens[0].lower())
    if brand is None:
        lowered = {token.lower() for token in tokens}
        if lowered & {"ryzen", "threadripper", "epyc", "athlon", "fx"}:
            brand = "AMD"
        elif lowered & {"core", "xeon", "pentium", "celeron", "ultra"}:
            brand = "Intel"
        elif "apple" in lowered:
            brand = "Apple"
    if brand is None:
        return None, None, "unknown_vendor"
    if tokens[0].lower() not in table.cpu_brands:
        tokens.insert(0, brand)
    else:
        tokens[0] = brand
    if len(tokens) < 2:
        return None, brand, "generic_name"
    return tokens, brand, None


def _is_ambiguous(raw: str, table: AliasTable) -> bool:
    """Marca nombres que el catálogo distingue por un calificador ausente."""

    lowered = raw.lower()
    for phrase, qualifiers in table.ambiguous_names:
        if not re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", lowered):
            continue
        qualified = any(
            re.search(rf"(?<!\w){re.escape(item)}(?!\w)", lowered)
            for item in qualifiers
        )
        if not qualified:
            return True
    return False


def normalize_gpu(raw: str, table: AliasTable) -> NormalizedName:
    """Normaliza un nombre de GPU y separa marca ensambladora y chip."""

    cleaned = clean_raw(raw)
    text = _split_fused_gpu(cleaned)
    tokens = text.split()
    partner, remainder = _board_partner(tokens, table)
    if not remainder:
        return NormalizedName(
            raw=str(raw),
            cleaned=cleaned,
            kind="gpu",
            board_partner=partner,
            reason="partner_only",
            flags=_flags(tokens, "gpu", cleaned),
        )
    text = _apply_patterns(" ".join(remainder))
    text = _apply_phrases(text, table)
    tokens = _drop_tokens(text.split(), table)
    if not tokens:
        return NormalizedName(
            raw=str(raw),
            cleaned=cleaned,
            kind="gpu",
            board_partner=partner,
            reason="generic_name",
            flags=_flags(tokens, "gpu", cleaned),
        )
    tokens, vendor, reason = _gpu_tokens(tokens, table)
    if tokens is None:
        return NormalizedName(
            raw=str(raw),
            cleaned=cleaned,
            kind="gpu",
            board_partner=partner,
            vendor=vendor,
            reason=reason,
            flags=_flags(remainder, "gpu", cleaned),
        )
    identity = " ".join(tokens)
    flags = _flags(tokens, "gpu", cleaned)
    if _is_ambiguous(cleaned, table):
        flags = (*flags, "ambiguous")
    return NormalizedName(
        raw=str(raw),
        cleaned=cleaned,
        kind="gpu",
        tokens=tuple(tokens),
        identity=identity,
        key=name_key(identity),
        vendor=vendor,
        board_partner=partner,
        flags=flags,
    )


def normalize_cpu(raw: str, table: AliasTable) -> NormalizedName:
    """Normaliza un nombre de CPU y limpia sufijos de benchmark."""

    cleaned = clean_raw(raw)
    text = _apply_patterns(cleaned)
    text = _apply_phrases(text, table)
    tokens = _drop_tokens(text.split(), table)
    if not tokens:
        return NormalizedName(
            raw=str(raw),
            cleaned=cleaned,
            kind="cpu",
            reason="generic_name",
        )
    tokens, vendor, reason = _cpu_tokens(tokens, table)
    if tokens is None:
        return NormalizedName(
            raw=str(raw),
            cleaned=cleaned,
            kind="cpu",
            vendor=vendor,
            reason=reason,
        )
    identity = " ".join(tokens)
    return NormalizedName(
        raw=str(raw),
        cleaned=cleaned,
        kind="cpu",
        tokens=tuple(tokens),
        identity=identity,
        key=name_key(identity),
        vendor=vendor,
        flags=_flags(tokens, "cpu", cleaned),
    )


def _json_rows(path: Path) -> list[dict[str, Any]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise RuntimeError(f"{path} no contiene una lista de piezas.")
    return payload


def _counter_records(
    source: str,
    kind: str,
    names: Iterable[str],
    table: AliasTable,
) -> list[NameRecord]:
    counts = Counter(str(name) for name in names if isinstance(name, str) and name.strip())
    records: list[NameRecord] = []
    for raw, occurrences in sorted(counts.items()):
        normalized = (
            normalize_gpu(raw, table) if kind == "gpu" else normalize_cpu(raw, table)
        )
        records.append(
            NameRecord(
                source=source,
                kind=kind,
                raw=raw,
                occurrences=occurrences,
                board_partner=normalized.board_partner,
            )
        )
    return records


def _pcpart_records(
    root: Path, table: AliasTable
) -> tuple[list[NameRecord], list[NameRecord], dict[str, Any]]:
    data = root / CONGELADO / "pcpart" / "data" / "json"
    gpus = _json_rows(data / "video-card.json")
    cpus = _json_rows(data / "cpu.json")
    gpu_records = _counter_records(
        "pcpart", "gpu", (row.get("chipset", "") for row in gpus), table
    )
    cpu_records = _counter_records(
        "pcpart", "cpu", (row.get("name", "") for row in cpus), table
    )

    detected = 0
    reference = 0
    unknown: Counter[str] = Counter()
    for row in gpus:
        raw = clean_raw(row.get("name", ""))
        partner, _ = _board_partner(_split_fused_gpu(raw).split(), table)
        if partner:
            detected += 1
            continue
        first = raw.split()[0].lower() if raw.split() else ""
        if first in table.vendors:
            reference += 1
        else:
            unknown[raw] += 1
    partner_stats = {
        "rows": len(gpus),
        "detected": detected,
        "reference_card": reference,
        "unknown": sum(unknown.values()),
        "unknown_examples": [
            {"name": name, "occurrences": count}
            for name, count in unknown.most_common(20)
        ],
    }
    return gpu_records, cpu_records, partner_stats


def _openml_records(root: Path, table: AliasTable) -> list[NameRecord]:
    path = root / CONGELADO / "fps-openml" / "dataset_44992.pq"
    frame = pd.read_parquet(path, columns=["GpuName", "CpuName"])
    return [
        *_counter_records("fps-openml", "gpu", frame["GpuName"].dropna(), table),
        *_counter_records("fps-openml", "cpu", frame["CpuName"].dropna(), table),
    ]


def _gpucheck_records(root: Path, table: AliasTable) -> list[NameRecord]:
    path = root / CONGELADO / "fps-gpucheck" / "archive.zip"
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        payload_name = next(
            (name for name in names if name.lower().endswith(".json")), None
        )
        if payload_name is None:
            raise RuntimeError(f"{path} no contiene un JSON.")
        payload = json.loads(archive.read(payload_name))
    names = [
        item.get("Name", "")
        for item in payload
        if isinstance(item, dict) and item.get("Name")
    ]
    return _counter_records("fps-gpucheck", "gpu", names, table)


def _blender_records(root: Path, table: AliasTable) -> list[NameRecord]:
    path = root / CONGELADO / "perf-blender" / "benchmarks-query.json"
    payload = json.loads(path.read_text(encoding="utf-8"))
    gpu_names: list[str] = []
    cpu_names: list[str] = []
    for row in payload.get("rows", []):
        if not isinstance(row, list) or len(row) < 2:
            continue
        name, compute_type = str(row[0]), str(row[1])
        if compute_type.upper() == "CPU":
            cpu_names.append(name)
        else:
            gpu_names.append(name)
    return [
        *_counter_records("perf-blender", "gpu", gpu_names, table),
        *_counter_records("perf-blender", "cpu", cpu_names, table),
    ]


def load_all_records(
    root: Path, table: AliasTable
) -> tuple[dict[str, list[NameRecord]], dict[str, Any]]:
    """Carga los nombres de todas las fuentes que alimentan el spec 1.3."""

    gpu_records, cpu_records, partner_stats = _pcpart_records(root, table)
    groups = {
        "pcpart": [*gpu_records, *cpu_records],
        "fps-openml": _openml_records(root, table),
        "fps-gpucheck": _gpucheck_records(root, table),
        "perf-blender": _blender_records(root, table),
    }
    return groups, partner_stats


def build_index(
    kind: str, records: Sequence[NameRecord], table: AliasTable
) -> tuple[CanonicalIndex, list[NormalizedName]]:
    """Construye el índice canónico de un tipo a partir de pcpart."""

    normalized: list[NormalizedName] = []
    by_key: dict[str, str] = {}
    catalog_names: dict[str, set[str]] = defaultdict(set)
    failures: list[NormalizedName] = []
    for record in records:
        cleaned = normalize_gpu(record.raw, table) if kind == "gpu" else normalize_cpu(
            record.raw, table
        )
        normalized.append(cleaned)
        if cleaned.identity is None or cleaned.key is None:
            failures.append(cleaned)
            continue
        catalog_names[cleaned.key].add(record.raw)
        current = by_key.get(cleaned.key)
        if current is None or (
            len(cleaned.identity.split()), cleaned.identity
        ) < (len(current.split()), current):
            by_key[cleaned.key] = cleaned.identity

    collisions: list[dict[str, Any]] = []
    for key, names in catalog_names.items():
        if len(names) > 1:
            collisions.append(
                {
                    "identity": by_key[key],
                    "catalog_names": sorted(names),
                }
            )
    index = CanonicalIndex(
        kind=kind,
        by_key=by_key,
        keys=tuple(sorted(by_key)),
        catalog_names={
            key: tuple(sorted(names)) for key, names in catalog_names.items()
        },
        collisions=tuple(sorted(collisions, key=lambda item: item["identity"])),
    )
    return index, failures


def match_name(
    record: NameRecord,
    index: CanonicalIndex,
    table: AliasTable,
) -> MatchResult:
    """Empareja un nombre con el índice: exacto, difuso o revisión manual."""

    normalized = (
        normalize_gpu(record.raw, table)
        if record.kind == "gpu"
        else normalize_cpu(record.raw, table)
    )
    base = {
        "record": record,
        "cleaned": normalized.cleaned,
        "normalized_key": normalized.key,
        "board_partner": normalized.board_partner,
        "flags": normalized.flags,
    }
    if normalized.identity is None or normalized.key is None:
        return MatchResult(
            identity=None,
            method="unmatched",
            reason=normalized.reason or "no_identity",
            **base,
        )

    if "multi_socket" in normalized.flags:
        return MatchResult(
            identity=None,
            method="unmatched",
            reason="multi_socket",
            **base,
        )
    if "ambiguous" in normalized.flags:
        return MatchResult(
            identity=None,
            method="ambiguous",
            reason="ambiguous_variant",
            **base,
        )

    if normalized.key in index.by_key:
        return MatchResult(
            identity=index.by_key[normalized.key],
            method="reference" if record.source == "pcpart" else "exact",
            **base,
        )

    extracted = process.extract(
        normalized.key,
        index.keys,
        scorer=fuzz.ratio,
        limit=10,
        score_cutoff=CANDIDATE_FLOOR,
    )
    candidates = tuple(
        (index.by_key[key], round(float(score), 2)) for key, score, _ in extracted
    )
    if not extracted:
        return MatchResult(
            identity=None,
            method="unmatched",
            reason="no_candidate",
            candidates=candidates,
            **base,
        )

    digits = _digits(normalized.key)
    suffix = _suffix(normalized.key)
    guarded = [
        (key, float(score))
        for key, score, _ in extracted
        if _digits(key) == digits and _suffix(key) == suffix
    ]
    if not guarded:
        best_key, best_score, _ = extracted[0]
        return MatchResult(
            identity=None,
            method="unmatched",
            reason="model_mismatch",
            score=round(float(best_score), 2),
            candidates=candidates,
            **base,
        )

    best_score = max(score for _, score in guarded)
    best = [
        (key, score) for key, score in guarded if abs(score - best_score) < 0.01
    ]
    if best_score < FUZZY_THRESHOLD:
        best_key = best[0][0]
        return MatchResult(
            identity=None,
            method="unmatched",
            reason="low_score",
            score=round(best_score, 2),
            candidates=candidates,
            **base,
        )
    if len(best) > 1:
        return MatchResult(
            identity=None,
            method="ambiguous",
            reason="ambiguous",
            score=round(best_score, 2),
            candidates=tuple(
                (index.by_key[key], round(score, 2)) for key, score in best
            ),
            **base,
        )
    best_key, score = best[0]
    return MatchResult(
        identity=index.by_key[best_key],
        method="fuzzy",
        score=round(float(score), 2),
        candidates=candidates,
        **base,
    )


def _pct(count: int, total: int) -> float:
    return round(100.0 * count / total, 2) if total else 0.0


def _entity_stats(matches: Sequence[MatchResult]) -> dict[str, Any]:
    total_records = sum(match.record.occurrences for match in matches)
    distinct = len(matches)
    matched = [match for match in matches if match.identity is not None]
    methods: Counter[str] = Counter(match.method for match in matches)
    reason_counts: Counter[str] = Counter(
        match.reason or match.method for match in matches if match.identity is None
    )
    cleaned_changes = sum(1 for match in matches if match.cleaned != match.record.raw)
    flags: Counter[str] = Counter(
        flag for match in matches for flag in match.flags
    )
    return {
        "distinct_names": distinct,
        "records_total": total_records,
        "matched_distinct": len(matched),
        "unmatched_distinct": distinct - len(matched),
        "matched_records": sum(match.record.occurrences for match in matched),
        "unmatched_records": total_records
        - sum(match.record.occurrences for match in matched),
        "match_pct_distinct": _pct(len(matched), distinct),
        "match_pct_records": _pct(
            sum(match.record.occurrences for match in matched), total_records
        ),
        "methods": dict(sorted(methods.items())),
        "unmatched_reasons": dict(sorted(reason_counts.items())),
        "cleaned_names": cleaned_changes,
        "flags": dict(sorted(flags.items())),
    }


def _source_entity(matches: Sequence[MatchResult], kind: str) -> dict[str, Any]:
    subset = [match for match in matches if match.record.kind == kind]
    if not subset:
        return {}
    return _entity_stats(subset)


def _source_metadata(root: Path) -> dict[str, Any]:
    payload = json.loads((root / FUENTES_PATH).read_text(encoding="utf-8"))
    sources = {
        source.get("id"): source
        for source in payload.get("sources", [])
        if isinstance(source, dict)
    }
    openml_internal = json.loads(
        (root / CONGELADO / "fps-openml" / "fuentes_internas.json").read_text(
            encoding="utf-8"
        )
    )
    metadata: dict[str, Any] = {}
    for source_id in ("pcpart", "fps-openml", "fps-gpucheck", "perf-blender"):
        record = sources.get(source_id, {})
        metadata[source_id] = {
            "id": source_id,
            "name": record.get("name"),
            "source_url": record.get("source_url"),
            "license": record.get("license"),
            "license_verification": record.get("license_verification"),
            "license_obligations": record.get("license_obligations", []),
            "license_detail": record.get("license_detail"),
            "license_observed": record.get("license_observed"),
            "license_observed_url": record.get("license_observed_url"),
            "approved_for_load": record.get("approved_for_load", False),
            "hash": record.get("hash"),
            "hash_scope": record.get("hash_scope"),
            "path": record.get("path"),
            "commit": record.get("commit"),
            "version": record.get("version"),
        }
    metadata["fps-openml"]["citation"] = openml_internal.get("citation")
    metadata["fps-openml"]["internal_sources"] = openml_internal.get(
        "original_dataset", {}
    )
    metadata["fps-openml"]["attribution"] = (
        "Datos de Sven Peeters et al., licencia CC BY. Este informe solo "
        "normaliza nombres; no modifica el Parquet congelado. Los cambios "
        "derivados se limitan a las identidades de este informe."
    )
    metadata["fps-gpucheck"]["attribution"] = (
        "Licencia observada en Kaggle: "
        f"{metadata['fps-gpucheck'].get('license_observed') or 'sin verificar'}. "
        "Fuente no aprobada para carga (1.5/1.6); este informe solo la usa "
        "para medir emparejamiento en 1.3."
    )
    metadata["pcpart"]["attribution"] = (
        "Código MIT (docyx/pc-part-dataset). Los datos provienen de "
        "PCPartPicker y sus términos no están verificados; pcpart no está "
        "aprobada para carga."
    )
    metadata["perf-blender"]["attribution"] = (
        "Blender Open Data, CC0: sin obligaciones de atribución."
    )
    return metadata


def _scope() -> dict[str, str]:
    return {
        "pcpart": (
            "gpu: chipset (identidad de chip) y name (marca ensambladora); "
            "cpu: name."
        ),
        "fps-openml": "gpu: GpuName; cpu: CpuName.",
        "fps-gpucheck": "gpu: Name.",
        "perf-blender": (
            "gpu: device_name con compute_type distinto de CPU; "
            "cpu: device_name con compute_type CPU."
        ),
    }


def _alias_examples(
    matches: Sequence[MatchResult], limit: int = 20
) -> list[dict[str, Any]]:
    variants: dict[str, set[str]] = defaultdict(set)
    sources: dict[str, set[str]] = defaultdict(set)
    kinds: dict[str, str] = {}
    for match in matches:
        if match.identity is None:
            continue
        variants[match.identity].add(match.record.raw)
        sources[match.identity].add(match.record.source)
        kinds[match.identity] = match.record.kind
    ordered = sorted(
        variants,
        key=lambda identity: (-len(variants[identity]), identity),
    )
    examples = []
    for identity in ordered:
        if len(variants[identity]) < 2:
            continue
        examples.append(
            {
                "identity": identity,
                "kind": kinds[identity],
                "sources": sorted(sources[identity]),
                "variants": sorted(variants[identity]),
            }
        )
        if len(examples) >= limit:
            break
    return examples


def analyze(root: Path = DEFAULT_ROOT) -> Analysis:
    """Ejecuta la normalización completa y construye el informe."""

    root = Path(root)
    table = load_alias_table(root)
    groups, partner_stats = load_all_records(root, table)

    gpu_index, gpu_failures = build_index(
        "gpu",
        [record for record in groups["pcpart"] if record.kind == "gpu"],
        table,
    )
    cpu_index, cpu_failures = build_index(
        "cpu",
        [record for record in groups["pcpart"] if record.kind == "cpu"],
        table,
    )
    indexes = {"gpu": gpu_index, "cpu": cpu_index}

    matches_by_source: dict[str, list[MatchResult]] = {}
    for source, records in groups.items():
        matches_by_source[source] = [
            match_name(record, indexes[record.kind], table) for record in records
        ]

    reference_failures = [
        failure for failure in (*gpu_failures, *cpu_failures)
        if failure.identity is None
    ]

    metadata = _source_metadata(root)
    scopes = _scope()
    source_reports: list[dict[str, Any]] = []
    all_matches: list[MatchResult] = []
    for source in ("pcpart", "fps-openml", "fps-gpucheck", "perf-blender"):
        matches = matches_by_source[source]
        all_matches.extend(matches)
        entity = {
            kind: _source_entity(matches, kind) for kind in ("gpu", "cpu")
        }
        entity = {kind: stats for kind, stats in entity.items() if stats}
        total_records = sum(stats["records_total"] for stats in entity.values())
        matched_records = sum(stats["matched_records"] for stats in entity.values())
        source_reports.append(
            {
                **metadata[source],
                "scope": scopes[source],
                "reference": source == "pcpart",
                "entities": entity,
                "totals": {
                    "distinct_names": sum(
                        stats["distinct_names"] for stats in entity.values()
                    ),
                    "records": total_records,
                    "matched_records": matched_records,
                    "unmatched_records": total_records - matched_records,
                    "match_pct_records": _pct(matched_records, total_records),
                    "match_pct_distinct": _pct(
                        sum(stats["matched_distinct"] for stats in entity.values()),
                        sum(stats["distinct_names"] for stats in entity.values()),
                    ),
                },
            }
        )

    alias_matches = [
        match for match in all_matches if match.identity is not None
    ]
    unmatched = [match for match in all_matches if match.identity is None]
    matched_records = sum(match.record.occurrences for match in alias_matches)
    total_records = sum(match.record.occurrences for match in all_matches)

    report = {
        "schema": "1.3",
        "title": "Normalización de nombres",
        "methodology": {
            "unit": "nombre distinto por fuente; los porcentajes ponderados usan apariciones",
            "identity": (
                "Fabricante del chip + línea + modelo. Para GPU, pcpart declara "
                "`chipset`; para CPU, `name`. La marca ensambladora se separa "
                "del chip y no forma parte de la identidad."
            ),
            "reference_source": (
                "pcpart es el catálogo de referencia (alimenta 1.5). Sus "
                "identidades son la lista canónica contra la que se emparejan "
                "las demás fuentes."
            ),
            "match_methods": {
                "reference": "nombre del catálogo de referencia",
                "exact": "clave idéntica tras limpiar y aplicar alias",
                "fuzzy": (
                    f"similitud rapidfuzz >= {FUZZY_THRESHOLD} y misma secuencia "
                    "de números (evita confundir 4070 con 4070 Ti)"
                ),
                "unmatched": "sin candidato seguro; va a revisión manual",
                "ambiguous": "varios candidatos igual de buenos; va a revisión manual",
            },
            "no_silent_discard": (
                "Todo nombre distinto aparece en 1.3-alias.csv; los no "
                "emparejados aparecen además en 1.3-no-emparejados.csv."
            ),
            "scope": (
                "GPU y CPU: son las entidades que comparten catálogo (1.5) y "
                "benchmarks de FPS (1.6). Otras categorías de pcpart no se "
                "emparejan entre fuentes en este spec."
            ),
            "licenses": (
                "Solo se leen copias congeladas. No se modifican archivos de "
                "las fuentes. Los créditos y obligaciones de cada licencia se "
                "registran por fuente."
            ),
            "rounding": "dos decimales; los conteos son exactos",
        },
        "sources": source_reports,
        "reference": {
            "source": "pcpart",
            "gpu_identities": len(gpu_index.by_key),
            "cpu_identities": len(cpu_index.by_key),
            "gpu_failures": [
                {"name": failure.raw, "reason": failure.reason}
                for failure in gpu_failures
            ],
            "cpu_failures": [
                {"name": failure.raw, "reason": failure.reason}
                for failure in cpu_failures
            ],
            "collisions": {
                "gpu": list(gpu_index.collisions),
                "cpu": list(cpu_index.collisions),
            },
            "reference_failures": len(reference_failures),
        },
        "board_partners": partner_stats,
        "alias_table": {
            "path": ALIAS_PATH.as_posix(),
            "version": table.version,
            "vendors": len(table.vendors),
            "board_partners": len(table.board_partners),
            "phrase_aliases": [
                {"from": source, "to": target}
                for source, target in table.phrase_aliases
            ],
            "ambiguous_names": [
                {"phrase": phrase, "qualifiers": list(qualifiers)}
                for phrase, qualifiers in table.ambiguous_names
            ],
            "drop_tokens": sorted(table.drop_tokens),
            "identities": {
                "gpu": len(gpu_index.by_key),
                "cpu": len(cpu_index.by_key),
            },
            "examples": _alias_examples(all_matches),
        },
        "summary": {
            "sources": len(source_reports),
            "distinct_names": len(all_matches),
            "records": total_records,
            "matched_records": matched_records,
            "unmatched_records": total_records - matched_records,
            "match_pct_records": _pct(matched_records, total_records),
            "matched_distinct": len(alias_matches),
            "unmatched_distinct": len(unmatched),
            "match_pct_distinct": _pct(len(alias_matches), len(all_matches)),
            "manual_review": len(unmatched),
            "outputs": {
                "report": REPORT_PATH.as_posix(),
                "alias_csv": ALIAS_CSV_PATH.as_posix(),
                "unmatched_csv": UNMATCHED_PATH.as_posix(),
            },
        },
    }
    return Analysis(report=report, mappings=all_matches)


def _candidates_text(match: MatchResult) -> str:
    return " | ".join(
        f"{identity} ({score:.2f})" for identity, score in match.candidates
    )


def write_outputs(analysis: Analysis, root: Path = DEFAULT_ROOT) -> dict[str, Path]:
    """Escribe el informe JSON y las dos listas CSV."""

    root = Path(root)
    report_path = root / REPORT_PATH
    alias_path = root / ALIAS_CSV_PATH
    unmatched_path = root / UNMATCHED_PATH
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(
        json.dumps(analysis.report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    mappings = sorted(
        analysis.mappings,
        key=lambda match: (
            match.record.source,
            match.record.kind,
            match.record.raw,
        ),
    )
    with alias_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(
            [
                "source",
                "kind",
                "raw_name",
                "identity",
                "method",
                "occurrences",
                "board_partner",
            ]
        )
        for match in mappings:
            writer.writerow(
                [
                    match.record.source,
                    match.record.kind,
                    match.record.raw,
                    match.identity or "",
                    match.method,
                    match.record.occurrences,
                    match.board_partner or "",
                ]
            )

    with unmatched_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(
            [
                "source",
                "kind",
                "raw_name",
                "cleaned_name",
                "occurrences",
                "reason",
                "best_candidate",
                "best_score",
                "candidates",
                "flags",
            ]
        )
        for match in mappings:
            if match.identity is not None:
                continue
            writer.writerow(
                [
                    match.record.source,
                    match.record.kind,
                    match.record.raw,
                    match.cleaned,
                    match.record.occurrences,
                    match.reason or match.method,
                    match.candidates[0][0] if match.candidates else "",
                    f"{match.score:.2f}" if match.score is not None else "",
                    _candidates_text(match),
                    ",".join(match.flags),
                ]
            )
    return {
        "report": report_path,
        "alias_csv": alias_path,
        "unmatched_csv": unmatched_path,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Normaliza nombres de GPU y CPU del spec 1.3."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=DEFAULT_ROOT,
        help="Carpeta datos/ del proyecto (por defecto, la del paquete).",
    )
    args = parser.parse_args(argv)
    root = args.root.resolve()
    analysis = analyze(root)
    paths = write_outputs(analysis, root)
    summary = analysis.report["summary"]
    print(
        f"Emparejados: {summary['matched_distinct']}/"
        f"{summary['distinct_names']} nombres "
        f"({summary['match_pct_distinct']:.2f} %) · "
        f"revisión manual: {summary['manual_review']}"
    )
    for source in analysis.report["sources"]:
        totals = source["totals"]
        print(
            f"{source['id']}: {totals['match_pct_records']:.2f} % de registros "
            f"({totals['matched_records']}/{totals['records']})"
        )
    print(f"Informe: {paths['report']}")
    print(f"Lista de no emparejados: {paths['unmatched_csv']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
