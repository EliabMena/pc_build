"""Normalización de nombres de las ocho categorías de pcpart (spec 1.3).

Construye identidades canónicas por categoría a partir de la copia congelada
de `pcpart` (el catálogo de referencia), limpia los nombres de las fuentes que
alimentan 1.3 y mide el emparejamiento por fuente. La referencia y la medición
se informan por separado: pcpart aporta identidades; las demás fuentes solo
tienen nombres de GPU y CPU y se usan para medir emparejamiento.

Las piezas diferenciadas no se fusionan: cuando un mismo nombre de pcpart
aparece con atributos distintos (capacidad, velocidad, vatios, etc.), cada
variante conserva una identidad propia. Lo que no se puede identificar se
conserva en una lista de revisión manual: nunca se descarta en silencio.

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


@dataclass(frozen=True)
class CategorySpec:
    """Categoría de pcpart incluida en el spec 1.3.

    `identity_strategy`:
    - `chip`: GPU; la identidad es el chip declarado en `chipset`.
    - `name`: CPU; la identidad es el nombre normalizado.
    - `name_attrs`: el nombre más los atributos que diferencian variantes.
    """

    kind: str
    category_id: str
    label: str
    source_file: str
    identity_strategy: str
    discriminator_fields: tuple[str, ...] = ()
    notes: str = ""


PCPART_CATEGORIES: tuple[CategorySpec, ...] = (
    CategorySpec(
        kind="cpu",
        category_id="cpu",
        label="CPU",
        source_file="cpu.json",
        identity_strategy="name",
        notes="Identidad por nombre; el catálogo no separa variantes de una CPU.",
    ),
    CategorySpec(
        kind="gpu",
        category_id="video_card",
        label="GPU",
        source_file="video-card.json",
        identity_strategy="chip",
        notes=(
            "Identidad por chip (`chipset`); la marca ensambladora se separa. "
            "Las tarjetas del mismo chip se agrupan en una identidad de chip."
        ),
    ),
    CategorySpec(
        kind="motherboard",
        category_id="motherboard",
        label="Placa madre",
        source_file="motherboard.json",
        identity_strategy="name_attrs",
        discriminator_fields=(
            "socket",
            "form_factor",
            "max_memory",
            "memory_slots",
            "color",
        ),
        notes="El mismo nombre con socket, formato, memoria o color distinto es otra pieza.",
    ),
    CategorySpec(
        kind="memory",
        category_id="memory",
        label="RAM",
        source_file="memory.json",
        identity_strategy="name_attrs",
        discriminator_fields=(
            "speed",
            "modules",
            "color",
            "cas_latency",
            "first_word_latency",
        ),
        notes=(
            "Velocidad, módulos y latencias distinguen kits; un color distinto "
            "también conserva identidad propia."
        ),
    ),
    CategorySpec(
        kind="case",
        category_id="case",
        label="Gabinete",
        source_file="case.json",
        identity_strategy="name_attrs",
        discriminator_fields=(
            "type",
            "color",
            "psu",
            "side_panel",
            "external_volume",
            "internal_35_bays",
        ),
        notes="Tipo, color, panel lateral, volumen y bahías diferencian variantes.",
    ),
    CategorySpec(
        kind="power_supply",
        category_id="power_supply",
        label="Fuente",
        source_file="power-supply.json",
        identity_strategy="name_attrs",
        discriminator_fields=("type", "efficiency", "wattage", "modular", "color"),
        notes="Vatios, eficiencia, modularidad y color diferencian variantes.",
    ),
    CategorySpec(
        kind="cpu_cooler",
        category_id="cpu_cooler",
        label="Cooler",
        source_file="cpu-cooler.json",
        identity_strategy="name_attrs",
        discriminator_fields=("size", "rpm", "noise_level", "color"),
        notes="Radiador, RPM, ruido y color diferencian variantes.",
    ),
    CategorySpec(
        kind="storage",
        category_id="storage",
        label="Almacenamiento",
        source_file="internal-hard-drive.json",
        identity_strategy="name_attrs",
        discriminator_fields=("capacity", "type", "cache", "form_factor", "interface"),
        notes="Capacidad, tipo, caché, formato e interfaz diferencian variantes.",
    ),
)

CATEGORY_BY_KIND: Mapping[str, CategorySpec] = {
    spec.kind: spec for spec in PCPART_CATEGORIES
}

# Categorías de pcpart que no forman parte de las ocho del spec 1.3.
OUT_OF_SCOPE_CATEGORIES: tuple[dict[str, str], ...] = (
    {
        "id": "external-hard-drive",
        "source_file": "external-hard-drive.json",
        "reason": "Almacenamiento externo: no se monta dentro del gabinete (misma decisión que 1.2).",
    },
    {
        "id": "case-accessory",
        "source_file": "case-accessory.json",
        "reason": "Accesorio de gabinete, no una de las ocho piezas del armado.",
    },
    {
        "id": "case-fan",
        "source_file": "case-fan.json",
        "reason": "Ventilador de gabinete; queda fuera de las ocho categorías del spec 1.3.",
    },
    {
        "id": "fan-controller",
        "source_file": "fan-controller.json",
        "reason": "Controlador de ventiladores; queda fuera de las ocho categorías.",
    },
    {
        "id": "thermal-paste",
        "source_file": "thermal-paste.json",
        "reason": "Pasta térmica; consumible, no una pieza del armado.",
    },
    {
        "id": "optical-drive",
        "source_file": "optical-drive.json",
        "reason": "Unidad óptica; fuera de las ocho categorías del spec 1.3.",
    },
    {
        "id": "sound-card",
        "source_file": "sound-card.json",
        "reason": "Tarjeta de sonido; fuera de las ocho categorías.",
    },
    {
        "id": "wired-network-card",
        "source_file": "wired-network-card.json",
        "reason": "Tarjeta de red cableada; fuera de las ocho categorías.",
    },
    {
        "id": "wireless-network-card",
        "source_file": "wireless-network-card.json",
        "reason": "Tarjeta de red inalámbrica; fuera de las ocho categorías.",
    },
    {
        "id": "headphones",
        "source_file": "headphones.json",
        "reason": "Periférico de audio; fuera del armado.",
    },
    {
        "id": "keyboard",
        "source_file": "keyboard.json",
        "reason": "Periférico; fuera del armado.",
    },
    {
        "id": "monitor",
        "source_file": "monitor.json",
        "reason": "Monitor; periférico, fuera del armado.",
    },
    {
        "id": "mouse",
        "source_file": "mouse.json",
        "reason": "Periférico; fuera del armado.",
    },
    {
        "id": "speakers",
        "source_file": "speakers.json",
        "reason": "Altavoces; periférico, fuera del armado.",
    },
    {
        "id": "ups",
        "source_file": "ups.json",
        "reason": "Sistema de alimentación ininterrumpida; fuera del armado.",
    },
    {
        "id": "webcam",
        "source_file": "webcam.json",
        "reason": "Cámara web; periférico, fuera del armado.",
    },
    {
        "id": "os",
        "source_file": "os.json",
        "reason": "Sistema operativo; software, no una pieza física.",
    },
)

OUT_OF_SCOPE_SOURCES: tuple[dict[str, str], ...] = (
    {
        "id": "specs-tpu",
        "reason": (
            "Fuente bloqueada y no descargada; 1.3 solo usa pcpart como "
            "referencia. No aporta nombres a este spec."
        ),
    },
    {
        "id": "steam-req",
        "reason": "Se incorpora en 1.6; no forma parte de 1.3.",
    },
)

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
    """Nombre distinto de una fuente, con su número de apariciones.

    `attributes` solo se usa en las categorías de pcpart que necesitan
    distinguir variantes del mismo nombre (RAM, almacenamiento, etc.). Cada
    elemento es `(campo, valor)` y nunca contiene precios.
    """

    source: str
    kind: str
    raw: str
    occurrences: int
    board_partner: str | None = None
    attributes: tuple[tuple[str, str], ...] = ()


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


def _attribute_text(value: Any) -> str:
    """Representa un valor de atributo sin inventar datos ni usar precios."""

    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(_attribute_text(item) for item in value) + "]"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    return clean_raw(str(value))


def _row_attributes(
    row: Mapping[str, Any], fields: Sequence[str]
) -> tuple[tuple[str, str], ...]:
    """Extrae solo los campos no vacíos; un campo vacío no aporta identidad."""

    attributes: list[tuple[str, str]] = []
    for field in fields:
        text = _attribute_text(row.get(field))
        if text:
            attributes.append((field, text))
    return tuple(attributes)


def _attributes_key(attributes: Sequence[tuple[str, str]]) -> str:
    return json.dumps(list(attributes), ensure_ascii=False, separators=(",", ":"))


def _format_attributes(attributes: Sequence[tuple[str, str]]) -> str:
    if not attributes:
        return "sin datos"
    return "; ".join(f"{field}={value}" for field, value in attributes)


def _identity_fields(spec: CategorySpec) -> list[str]:
    if spec.identity_strategy == "chip":
        return ["chipset"]
    if spec.identity_strategy == "name":
        return ["name"]
    return list(spec.discriminator_fields)


def normalize_piece(
    raw: str,
    kind: str,
    attributes: Sequence[tuple[str, str]] = (),
) -> NormalizedName:
    """Normaliza una pieza de una categoría sin vocabulario de GPU/CPU."""

    cleaned = clean_raw(raw)
    if not cleaned:
        return NormalizedName(
            raw=str(raw),
            cleaned=cleaned,
            kind=kind,
            reason="missing_name",
        )
    flags = () if attributes else ("unknown_attributes",)
    return NormalizedName(
        raw=str(raw),
        cleaned=cleaned,
        kind=kind,
        tokens=tuple(cleaned.split()),
        identity=cleaned,
        key=name_key(cleaned),
        flags=flags,
    )


def normalize_reference(record: NameRecord, table: AliasTable) -> NormalizedName:
    """Normaliza un registro según su categoría de pcpart."""

    if record.kind == "gpu":
        return normalize_gpu(record.raw, table)
    if record.kind == "cpu":
        return normalize_cpu(record.raw, table)
    return normalize_piece(record.raw, record.kind, record.attributes)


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
    counts = Counter(str(name) for name in names if isinstance(name, str))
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


def _attribute_records(
    source: str,
    kind: str,
    rows: Sequence[Mapping[str, Any]],
    fields: Sequence[str],
) -> list[NameRecord]:
    """Agrupa filas por nombre y atributos; nunca descarta nombres vacíos."""

    counts: Counter[tuple[str, tuple[tuple[str, str], ...]]] = Counter()
    for row in rows:
        raw = str(row.get("name", ""))
        attributes = _row_attributes(row, fields)
        counts[(raw, attributes)] += 1
    return [
        NameRecord(
            source=source,
            kind=kind,
            raw=raw,
            occurrences=occurrences,
            attributes=attributes,
        )
        for (raw, attributes), occurrences in sorted(counts.items())
    ]


def load_pcpart_rows(root: Path) -> dict[str, list[dict[str, Any]]]:
    """Lee las ocho categorías incluidas en 1.3 desde la copia congelada."""

    data = root / CONGELADO / "pcpart" / "data" / "json"
    return {
        spec.kind: _json_rows(data / spec.source_file)
        for spec in PCPART_CATEGORIES
    }


def _pcpart_records(
    root: Path, table: AliasTable
) -> tuple[list[NameRecord], dict[str, Any]]:
    rows_by_kind = load_pcpart_rows(root)
    records: list[NameRecord] = []
    for spec in PCPART_CATEGORIES:
        rows = rows_by_kind[spec.kind]
        if spec.identity_strategy == "chip":
            records.extend(
                _counter_records(
                    "pcpart", spec.kind, (row.get("chipset", "") for row in rows), table
                )
            )
        elif spec.identity_strategy == "name":
            records.extend(
                _counter_records(
                    "pcpart", spec.kind, (row.get("name", "") for row in rows), table
                )
            )
        else:
            records.extend(
                _attribute_records(
                    "pcpart", spec.kind, rows, spec.discriminator_fields
                )
            )

    gpus = rows_by_kind["gpu"]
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
    return records, partner_stats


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

    pcpart_records, partner_stats = _pcpart_records(root, table)
    groups = {
        "pcpart": pcpart_records,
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


def _reference_category_stats(
    spec: CategorySpec,
    records: Sequence[NameRecord],
    index: CanonicalIndex,
    matches: Sequence[MatchResult],
    variant_names: Mapping[str, int],
) -> dict[str, Any]:
    """Denominadores de referencia de una categoría; no son emparejamiento."""

    rows_total = sum(record.occurrences for record in records)
    reviewed = [match for match in matches if match.identity is None]
    reviewed_records = sum(match.record.occurrences for match in reviewed)
    missing_attributes: Counter[str] = Counter()
    if spec.discriminator_fields:
        for record in records:
            present = dict(record.attributes)
            for field in spec.discriminator_fields:
                if not present.get(field):
                    missing_attributes[field] += record.occurrences
    return {
        "id": spec.category_id,
        "kind": spec.kind,
        "label": spec.label,
        "source": "pcpart",
        "source_file": spec.source_file,
        "role": "reference",
        "identity_strategy": spec.identity_strategy,
        "identity_fields": _identity_fields(spec),
        "notes": spec.notes,
        "rows_total": rows_total,
        "records_total": rows_total,
        "distinct_names": len({record.raw for record in records}),
        "distinct_variants": len(records),
        "identities": len(index.by_key),
        "identity_coverage_pct": _pct(rows_total - reviewed_records, rows_total),
        "manual_review_variants": len(reviewed),
        "manual_review_records": reviewed_records,
        "failures": [
            {"name": match.record.raw, "reason": match.reason or match.method}
            for match in reviewed
        ],
        "variant_names_split": len(variant_names),
        "variant_examples": [
            {"base_name": name, "identities": count}
            for name, count in sorted(variant_names.items())[:20]
        ],
        "unknown_attribute_variants": sum(
            1 for record in records if spec.discriminator_fields and not record.attributes
        ),
        "missing_attribute_rows": dict(sorted(missing_attributes.items())),
        "collisions": list(index.collisions),
        "collisions_count": len(index.collisions),
    }


def build_reference(
    kind: str, records: Sequence[NameRecord], table: AliasTable
) -> tuple[CanonicalIndex, list[MatchResult], dict[str, Any]]:
    """Construye identidades de referencia de una categoría de pcpart.

    GPU y CPU conservan el emparejamiento por chip/nombre ya probado. Las
    demás categorías separan cada combinación de atributos: un mismo nombre con
    capacidad, velocidad o vatios distintos no se fusiona.
    """

    spec = CATEGORY_BY_KIND[kind]
    variant_names: dict[str, int] = {}
    if spec.identity_strategy in {"chip", "name"}:
        index, _failures = build_index(kind, records, table)
        matches = [match_name(record, index, table) for record in records]
    else:
        groups: dict[str, list[tuple[NameRecord, NormalizedName]]] = defaultdict(list)
        failures: list[tuple[NameRecord, NormalizedName]] = []
        for record in records:
            normalized = normalize_piece(record.raw, kind, record.attributes)
            if normalized.identity is None or normalized.key is None:
                failures.append((record, normalized))
                continue
            groups[normalized.key].append((record, normalized))

        by_key: dict[str, str] = {}
        catalog_names: dict[str, set[str]] = defaultdict(set)
        matches = []
        for base_key, group in groups.items():
            signatures = {record.attributes for record, _ in group}
            multiple = len(signatures) > 1
            if multiple:
                base_identity = group[0][1].identity or ""
                variant_names[base_identity] = len(signatures)
            for record, normalized in group:
                if multiple:
                    key = f"{kind}:{base_key}#{_attributes_key(record.attributes)}"
                    identity = (
                        f"{normalized.identity} "
                        f"[{_format_attributes(record.attributes)}]"
                    )
                else:
                    key = f"{kind}:{base_key}"
                    identity = normalized.identity
                by_key[key] = identity
                catalog_names[key].add(record.raw)
                matches.append(
                    MatchResult(
                        record=record,
                        cleaned=normalized.cleaned,
                        normalized_key=key,
                        identity=identity,
                        method="reference",
                        flags=normalized.flags,
                    )
                )
        for record, normalized in failures:
            matches.append(
                MatchResult(
                    record=record,
                    cleaned=normalized.cleaned,
                    normalized_key=normalized.key,
                    identity=None,
                    method="unmatched",
                    reason=normalized.reason or "no_identity",
                    flags=normalized.flags,
                )
            )

        collisions = [
            {"identity": by_key[key], "catalog_names": sorted(names)}
            for key, names in catalog_names.items()
            if len(names) > 1
        ]
        index = CanonicalIndex(
            kind=kind,
            by_key=by_key,
            keys=tuple(sorted(by_key)),
            catalog_names={
                key: tuple(sorted(names)) for key, names in catalog_names.items()
            },
            collisions=tuple(
                sorted(collisions, key=lambda item: item["identity"])
            ),
        )

    stats = _reference_category_stats(
        spec, records, index, matches, variant_names
    )
    return index, matches, stats


def match_name(
    record: NameRecord,
    index: CanonicalIndex,
    table: AliasTable,
) -> MatchResult:
    """Empareja un nombre con el índice: exacto, difuso o revisión manual."""

    normalized = normalize_reference(record, table)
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

    if record.kind not in {"gpu", "cpu"}:
        scoped_key = f"{record.kind}:{normalized.key}"
        if scoped_key in index.by_key:
            return MatchResult(
                identity=index.by_key[scoped_key],
                method="reference" if record.source == "pcpart" else "exact",
                **base,
            )
        variant_key = (
            f"{record.kind}:{normalized.key}#{_attributes_key(record.attributes)}"
        )
        if variant_key in index.by_key:
            return MatchResult(
                identity=index.by_key[variant_key],
                method="reference" if record.source == "pcpart" else "exact",
                **base,
            )
        if any(
            key.startswith(f"{record.kind}:{normalized.key}#") for key in index.keys
        ):
            return MatchResult(
                identity=None,
                method="ambiguous",
                reason="ambiguous_variant",
                **base,
            )
        return MatchResult(
            identity=None,
            method="unmatched",
            reason="no_candidate",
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
    distinct_variants = len(matches)
    distinct_names = len({match.record.raw for match in matches})
    matched = [match for match in matches if match.identity is not None]
    identities = len({match.identity for match in matched})
    methods: Counter[str] = Counter(match.method for match in matches)
    reason_counts: Counter[str] = Counter(
        match.reason or match.method for match in matches if match.identity is None
    )
    cleaned_changes = sum(1 for match in matches if match.cleaned != match.record.raw)
    flags: Counter[str] = Counter(
        flag for match in matches for flag in match.flags
    )
    return {
        "distinct_names": distinct_names,
        "distinct_variants": distinct_variants,
        "identities": identities,
        "records_total": total_records,
        "matched_distinct": len(matched),
        "unmatched_distinct": distinct_variants - len(matched),
        "matched_records": sum(match.record.occurrences for match in matched),
        "unmatched_records": total_records
        - sum(match.record.occurrences for match in matched),
        "match_pct_distinct": _pct(len(matched), distinct_variants),
        "match_pct_variants": _pct(len(matched), distinct_variants),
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
    pcpart = "; ".join(
        f"{spec.category_id}: {spec.source_file} "
        f"({', '.join(_identity_fields(spec))})"
        for spec in PCPART_CATEGORIES
    )
    return {
        "pcpart": f"Referencia de ocho categorías: {pcpart}.",
        "fps-openml": "Medición: gpu: GpuName; cpu: CpuName.",
        "fps-gpucheck": "Medición: gpu: Name.",
        "perf-blender": (
            "Medición: gpu: device_name con compute_type distinto de CPU; "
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

    indexes: dict[str, CanonicalIndex] = {}
    reference_matches: dict[str, list[MatchResult]] = {}
    reference_categories: list[dict[str, Any]] = []
    for spec in PCPART_CATEGORIES:
        records = [record for record in groups["pcpart"] if record.kind == spec.kind]
        index, matches, stats = build_reference(spec.kind, records, table)
        indexes[spec.kind] = index
        reference_matches[spec.kind] = matches
        reference_categories.append(stats)

    matches_by_source: dict[str, list[MatchResult]] = {
        "pcpart": [
            match
            for spec in PCPART_CATEGORIES
            for match in reference_matches[spec.kind]
        ],
        "fps-openml": [],
        "fps-gpucheck": [],
        "perf-blender": [],
    }
    for source in ("fps-openml", "fps-gpucheck", "perf-blender"):
        matches_by_source[source] = [
            match_name(record, indexes[record.kind], table)
            for record in groups[source]
        ]

    reference_manual = [
        match
        for spec in PCPART_CATEGORIES
        for match in reference_matches[spec.kind]
        if match.identity is None
    ]

    metadata = _source_metadata(root)
    scopes = _scope()
    measured_kinds = ("gpu", "cpu")
    source_reports: list[dict[str, Any]] = []
    all_matches: list[MatchResult] = []
    for source in ("pcpart", "fps-openml", "fps-gpucheck", "perf-blender"):
        matches = matches_by_source[source]
        all_matches.extend(matches)
        kinds = (
            [spec.kind for spec in PCPART_CATEGORIES]
            if source == "pcpart"
            else list(measured_kinds)
        )
        entity = {kind: _source_entity(matches, kind) for kind in kinds}
        entity = {kind: stats for kind, stats in entity.items() if stats}
        total_records = sum(stats["records_total"] for stats in entity.values())
        matched_records = sum(stats["matched_records"] for stats in entity.values())
        distinct_variants = sum(
            stats["distinct_variants"] for stats in entity.values()
        )
        matched_variants = sum(stats["matched_distinct"] for stats in entity.values())
        role = "reference" if source == "pcpart" else "measurement"
        metric = "identity_coverage" if role == "reference" else "name_matching"
        source_reports.append(
            {
                **metadata[source],
                "role": role,
                "metric": metric,
                "reference": source == "pcpart",
                "scope": scopes[source],
                "denominators": {
                    "records": total_records,
                    "distinct_names_by_category": sum(
                        stats["distinct_names"] for stats in entity.values()
                    ),
                    "distinct_variants": distinct_variants,
                },
                "entities": entity,
                "totals": {
                    "distinct_names": sum(
                        stats["distinct_names"] for stats in entity.values()
                    ),
                    "distinct_variants": distinct_variants,
                    "records": total_records,
                    "matched_records": matched_records,
                    "unmatched_records": total_records - matched_records,
                    "matched_variants": matched_variants,
                    "match_pct_records": _pct(matched_records, total_records),
                    "coverage_pct_records": _pct(matched_records, total_records)
                    if role == "reference"
                    else None,
                    "match_pct_distinct": _pct(matched_variants, distinct_variants),
                    "match_pct_variants": _pct(matched_variants, distinct_variants),
                },
            }
        )

    alias_matches = [
        match for match in all_matches if match.identity is not None
    ]
    unmatched = [match for match in all_matches if match.identity is None]
    matched_records = sum(match.record.occurrences for match in alias_matches)
    total_records = sum(match.record.occurrences for match in all_matches)
    reference_totals = {
        "categories": len(reference_categories),
        "rows": sum(category["rows_total"] for category in reference_categories),
        "identities": sum(category["identities"] for category in reference_categories),
        "manual_review_variants": len(reference_manual),
        "manual_review_records": sum(
            match.record.occurrences for match in reference_manual
        ),
    }
    matching_sources = [
        {
            "id": source["id"],
            "role": "measurement",
            "kinds": sorted(source["entities"]),
            "records": source["totals"]["records"],
            "matched_records": source["totals"]["matched_records"],
            "match_pct_records": source["totals"]["match_pct_records"],
        }
        for source in source_reports
        if source["role"] == "measurement"
    ]

    report = {
        "schema": "1.3",
        "title": "Normalización de nombres",
        "methodology": {
            "unit": (
                "Referencia: fila de pcpart. Medición: nombre distinto por "
                "fuente. Los porcentajes ponderados usan apariciones."
            ),
            "identity": (
                "Una identidad por categoría. GPU: chip declarado en `chipset`, "
                "separando la marca ensambladora. CPU: `name` normalizado. Las "
                "demás categorías: nombre más los atributos que distinguen "
                "variantes (capacidad, velocidad, vatios, etc.)."
            ),
            "reference_source": (
                "pcpart es el catálogo de referencia (alimenta 1.5). Solo "
                "pcpart define identidades de las ocho categorías."
            ),
            "reference_vs_matching": (
                "La sección `reference` mide cobertura de identidad de pcpart. "
                "La sección `matching` mide emparejamiento de nombres de otras "
                "fuentes contra la referencia. No se mezclan denominadores."
            ),
            "denominators": (
                "`rows_total`/`records` son filas exactas de la copia congelada. "
                "`distinct_names` cuenta textos únicos por categoría; un mismo "
                "texto en dos categorías cuenta dos veces. `distinct_variants` "
                "cuenta nombre más atributos. `identities` cuenta claves únicas."
            ),
            "variant_identity": (
                "Si un nombre de pcpart aparece con atributos distintos, cada "
                "combinación recibe una identidad propia con sufijo de campos. "
                "Nunca se fusionan variantes diferenciadas."
            ),
            "match_methods": {
                "reference": "identidad del catálogo de referencia",
                "exact": "clave idéntica tras limpiar y aplicar alias",
                "fuzzy": (
                    f"similitud rapidfuzz >= {FUZZY_THRESHOLD} y misma secuencia "
                    "de números (evita confundir 4070 con 4070 Ti)"
                ),
                "unmatched": "sin candidato seguro; va a revisión manual",
                "ambiguous": "varios candidatos igual de buenos; va a revisión manual",
            },
            "no_silent_discard": (
                "Toda variante de pcpart aparece en 1.3-alias.csv con sus "
                "atributos; los no emparejados o sin identidad aparecen además "
                "en 1.3-no-emparejados.csv."
            ),
            "categories": [
                {
                    "id": spec.category_id,
                    "kind": spec.kind,
                    "label": spec.label,
                    "source_file": spec.source_file,
                    "identity_strategy": spec.identity_strategy,
                    "identity_fields": _identity_fields(spec),
                    "notes": spec.notes,
                }
                for spec in PCPART_CATEGORIES
            ],
            "out_of_scope": (
                "Las categorías listadas en `out_of_scope` no se procesan en "
                "1.3; no aportan identidades ni denominadores."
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
            "role": "reference",
            "metric": "identity_coverage",
            "categories": reference_categories,
            "totals": reference_totals,
            "gpu_identities": len(indexes["gpu"].by_key),
            "cpu_identities": len(indexes["cpu"].by_key),
            "gpu_failures": [
                {"name": match.record.raw, "reason": match.reason or match.method}
                for match in reference_matches["gpu"]
                if match.identity is None
            ],
            "cpu_failures": [
                {"name": match.record.raw, "reason": match.reason or match.method}
                for match in reference_matches["cpu"]
                if match.identity is None
            ],
            "collisions": {
                spec.kind: list(indexes[spec.kind].collisions)
                for spec in PCPART_CATEGORIES
            },
            "reference_failures": len(reference_manual),
        },
        "matching": {
            "role": "measurement",
            "measured_kinds": list(measured_kinds),
            "not_measured_kinds": [
                spec.category_id
                for spec in PCPART_CATEGORIES
                if spec.kind not in measured_kinds
            ],
            "sources": matching_sources,
            "note": (
                "Solo fps-openml, fps-gpucheck y perf-blender aportan nombres "
                "para medir emparejamiento, y solo de GPU/CPU. Las otras seis "
                "categorías no tienen fuente externa en 1.3."
            ),
        },
        "out_of_scope": {
            "categories": list(OUT_OF_SCOPE_CATEGORIES),
            "sources": list(OUT_OF_SCOPE_SOURCES),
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
                spec.kind: len(indexes[spec.kind].by_key)
                for spec in PCPART_CATEGORIES
            },
            "examples": _alias_examples(all_matches),
        },
        "summary": {
            "sources": len(source_reports),
            "reference_categories": len(reference_categories),
            "out_of_scope_categories": len(OUT_OF_SCOPE_CATEGORIES),
            "distinct_names": len(
                {(match.record.source, match.record.raw) for match in all_matches}
            ),
            "distinct_variants": len(all_matches),
            "records": total_records,
            "matched_records": matched_records,
            "unmatched_records": total_records - matched_records,
            "match_pct_records": _pct(matched_records, total_records),
            "matched_distinct": len(alias_matches),
            "unmatched_distinct": len(unmatched),
            "match_pct_distinct": _pct(len(alias_matches), len(all_matches)),
            "match_pct_variants": _pct(len(alias_matches), len(all_matches)),
            "manual_review": len(unmatched),
            "manual_review_records": sum(
                match.record.occurrences for match in unmatched
            ),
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
            match.record.attributes,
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
                "attributes",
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
                    _format_attributes(match.record.attributes),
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
                "attributes",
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
                    _format_attributes(match.record.attributes),
                ]
            )
    return {
        "report": report_path,
        "alias_csv": alias_path,
        "unmatched_csv": unmatched_path,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Normaliza nombres de las ocho categorías de pcpart (spec 1.3)."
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
    reference = analysis.report["reference"]
    print(
        f"Referencia pcpart: {reference['totals']['categories']} categorías, "
        f"{reference['totals']['rows']} filas, "
        f"{reference['totals']['identities']} identidades · "
        f"revisión manual: {reference['totals']['manual_review_records']}"
    )
    for category in reference["categories"]:
        print(
            f"  {category['label']}: {category['rows_total']} filas, "
            f"{category['distinct_names']} nombres, "
            f"{category['identities']} identidades, "
            f"{category['manual_review_records']} en revisión"
        )
    measurement = [
        match for match in analysis.mappings if match.record.source != "pcpart"
    ]
    matched_measurement = [
        match for match in measurement if match.identity is not None
    ]
    print(
        f"Medición: {len(matched_measurement)}/{len(measurement)} variantes "
        f"({100.0 * len(matched_measurement) / len(measurement):.2f} %) · "
        f"revisión manual: {len(measurement) - len(matched_measurement)}"
    )
    for source in analysis.report["sources"]:
        totals = source["totals"]
        metric = "cobertura" if source["role"] == "reference" else "emparejamiento"
        print(
            f"  {source['id']} ({metric}): "
            f"{totals['match_pct_records']:.2f} % de registros "
            f"({totals['matched_records']}/{totals['records']})"
        )
    print(f"Informe: {paths['report']}")
    print(f"Lista de no emparejados: {paths['unmatched_csv']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
