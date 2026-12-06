"""Carga del catálogo de `pcpart` en PostgreSQL (spec 1.5).

Lee únicamente la copia congelada y aprobada de `pcpart`, verifica su huella,
y carga piezas, especificaciones y su fuente de origen. No crea ni altera
tablas: el esquema lo administran las migraciones de `api/`.

Reglas:
- Ejecutar la carga dos veces no duplica piezas (clave `source_record_id`).
- El precio faltante queda NULL, nunca cero.
- Un dato ausente en la fuente queda NULL: no se infiere ni se completa.
- Los campos con decisión «no verificable» del informe 1.2 no se inventan.
- La marca solo se asigna con evidencia del vocabulario
  `normalizacion/marcas.json`; si no hay evidencia, la marca queda
  desconocida y, como `components.brand` es NOT NULL, la carga se detiene
  sin inventar un valor (datos/ no altera el esquema).

Uso:
    uv run python -m pc_builder_data.carga --database-url "$DATABASE_URL"
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import psycopg

from pc_builder_data.fuentes import hash_copy
from pc_builder_data.nombres import clean_raw

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
JSON_DIR = Path("congelado") / "pcpart" / "data" / "json"
REPORT_PATH = Path("informes") / "1.5-carga-catalogo.json"
BRANDS_PATH = Path("normalizacion") / "marcas.json"
SOURCE_ID = "pcpart"
CHUNK_SIZE = 500

MB_FORM_FACTORS = {
    "ATX": "atx",
    "Micro ATX": "micro_atx",
    "Mini ITX": "mini_itx",
    "EATX": "eatx",
    "XL ATX": "xl_atx",
    "SSI EEB": "ssi_eeb",
    "Thin Mini ITX": "thin_mini_itx",
    "SSI CEB": "ssi_ceb",
    "HPTX": "hptx",
    "Mini DTX": "mini_dtx",
    "Flex ATX": "flex_atx",
}

MEMORY_TYPES = {2: "ddr2", 3: "ddr3", 4: "ddr4", 5: "ddr5"}

GPU_VENDOR_PREFIXES = {
    "geforce": "nvidia",
    "quadro": "nvidia",
    "rtx": "nvidia",
    "titan": "nvidia",
    "t1000": "nvidia",
    "t400": "nvidia",
    "t600": "nvidia",
    "nvs": "nvidia",
    "radeon": "amd",
    "firepro": "amd",
    "vega": "amd",
    "firegl": "amd",
    "arc": "intel",
}

SPANISH_MONTHS = {
    "enero": 1,
    "febrero": 2,
    "marzo": 3,
    "abril": 4,
    "mayo": 5,
    "junio": 6,
    "julio": 7,
    "agosto": 8,
    "septiembre": 9,
    "octubre": 10,
    "noviembre": 11,
    "diciembre": 12,
}

SOURCE_DATE = re.compile(
    r"\b(" + "|".join(SPANISH_MONTHS) + r")\s+de\s+(\d{4})\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class CategorySpec:
    """Categoría del catálogo y su tabla de especificaciones."""

    category: str
    label: str
    file: str
    table: str
    columns: tuple[str, ...]
    fields: tuple[tuple[str, str], ...]
    connector_field: str | None = None


CATEGORY_SPECS: tuple[CategorySpec, ...] = (
    CategorySpec(
        category="cpu",
        label="CPU",
        file="cpu.json",
        table="cpu_specs",
        columns=("socket", "tdp_w", "integrated_graphics"),
        fields=(
            ("socket", "socket"),
            ("tdp", "tdp_w"),
            ("integrated_graphics", "integrated_graphics"),
        ),
    ),
    CategorySpec(
        category="motherboard",
        label="Placa madre",
        file="motherboard.json",
        table="motherboard_specs",
        columns=(
            "socket",
            "memory_type",
            "form_factor",
            "memory_slots",
            "max_memory_gb",
            "m2_slots",
            "sata_ports",
        ),
        fields=(
            ("socket", "socket"),
            ("memory_type", "memory_type"),
            ("form_factor", "form_factor"),
            ("memory_slots", "memory_slots"),
            ("max_memory", "max_memory_gb"),
            ("m2_slots", "m2_slots"),
            ("sata_ports", "sata_ports"),
        ),
    ),
    CategorySpec(
        category="memory",
        label="RAM",
        file="memory.json",
        table="memory_specs",
        columns=(
            "memory_type",
            "module_count",
            "capacity_gb",
            "speed_mhz",
            "lighting",
        ),
        fields=(
            ("type", "memory_type"),
            ("module_count", "module_count"),
            ("capacity_gb", "capacity_gb"),
            ("speed_mhz", "speed_mhz"),
            ("lighting", "lighting"),
        ),
    ),
    CategorySpec(
        category="gpu",
        label="GPU",
        file="video-card.json",
        table="gpu_specs",
        columns=(
            "chip_manufacturer",
            "length_mm",
            "power_consumption_w",
        ),
        fields=(
            ("chip_manufacturer", "chip_manufacturer"),
            ("length_mm", "length_mm"),
            ("power_consumption_w", "power_consumption_w"),
        ),
        connector_field="power_connectors",
    ),
    CategorySpec(
        category="case",
        label="Gabinete",
        file="case.json",
        table="case_specs",
        columns=(
            "supported_motherboard_form_factors",
            "max_gpu_length_mm",
            "max_cooler_height_mm",
            "supported_radiators_mm",
        ),
        fields=(
            (
                "supported_motherboard_form_factors",
                "supported_motherboard_form_factors",
            ),
            ("max_gpu_length_mm", "max_gpu_length_mm"),
            ("max_cooler_height_mm", "max_cooler_height_mm"),
            ("supported_radiators", "supported_radiators_mm"),
        ),
    ),
    CategorySpec(
        category="psu",
        label="Fuente",
        file="power-supply.json",
        table="psu_specs",
        columns=("wattage_w", "efficiency_certification"),
        fields=(
            ("wattage", "wattage_w"),
            ("efficiency_certification", "efficiency_certification"),
        ),
        connector_field="connectors",
    ),
    CategorySpec(
        category="cooler",
        label="Cooler",
        file="cpu-cooler.json",
        table="cooler_specs",
        columns=(
            "cooler_type",
            "air_height_mm",
            "radiator_size_mm",
            "supported_sockets",
        ),
        fields=(
            ("type", "cooler_type"),
            ("air_height_mm", "air_height_mm"),
            ("radiator_size_mm", "radiator_size_mm"),
            ("supported_sockets", "supported_sockets"),
        ),
    ),
    CategorySpec(
        category="storage",
        label="Almacenamiento",
        file="internal-hard-drive.json",
        table="storage_specs",
        columns=("interface", "form_factor"),
        fields=(
            ("interface", "interface"),
            ("form_factor", "form_factor"),
        ),
    ),
)

MAPPERS = {
    "cpu": lambda row: map_cpu_specs(row),
    "motherboard": lambda row: map_motherboard_specs(row),
    "memory": lambda row: map_memory_specs(row),
    "gpu": lambda row: map_gpu_specs(row),
    "case": lambda row: map_case_specs(row),
    "psu": lambda row: map_psu_specs(row),
    "cooler": lambda row: map_cooler_specs(row),
    "storage": lambda row: map_storage_specs(row),
}


@dataclass(frozen=True)
class ComponentRecord:
    category: str
    brand: str
    name: str
    price: Decimal | None
    record_id: str
    specs: dict[str, Any]


@dataclass(frozen=True)
class BrandVocabulary:
    """Evidencia versionada de marcas para ``components.brand``."""

    version: int
    single: frozenset[str]
    compound: Mapping[str, str]
    max_tokens: int


@dataclass(frozen=True)
class BrandUnknown:
    """Pieza cuya marca no tiene evidencia en el vocabulario."""

    category: str
    record_id: str
    name: str


class UnknownBrandError(RuntimeError):
    """Bloqueo: ``components.brand`` es NOT NULL y no admite desconocido."""

    def __init__(self, unknown: Sequence[BrandUnknown]) -> None:
        self.unknown = tuple(unknown)
        sample = "\n".join(
            f"  - {item.category} {item.record_id}: {item.name!r}"
            for item in self.unknown[:20]
        )
        extra = (
            f"\n  ... y {len(self.unknown) - 20} más"
            if len(self.unknown) > 20
            else ""
        )
        super().__init__(
            f"{len(self.unknown)} piezas sin marca con evidencia en "
            f"{BRANDS_PATH.as_posix()}. `components.brand` es TEXT NOT NULL "
            "y `datos/` no altera el esquema: no se puede representar la "
            "marca desconocida ni inventar un valor. Se detiene la carga.\n"
            f"{sample}{extra}"
        )


def parse_price(value: Any) -> Decimal | None:
    """Precio de referencia; ausente o inválido queda NULL, nunca cero."""

    if value is None or isinstance(value, bool):
        return None
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    if not amount.is_finite() or amount < 0:
        return None
    return amount.quantize(Decimal("0.01"))


def component_brand(
    name: str, vocabulary: BrandVocabulary
) -> str | None:
    """Marca con evidencia en el vocabulario; sin evidencia no se inventa.

    Se prueba primero el prefijo compuesto más largo (p. ej. «Cooler
    Master», «Western Digital») y luego un token suelto. Si nada del
    vocabulario coincide, devuelve ``None``: la marca queda desconocida y la
    carga se detiene (ver :class:`UnknownBrandError`).
    """

    cleaned = clean_raw(name) if name else ""
    tokens = cleaned.split()
    if not tokens:
        return None
    lowered = [token.lower() for token in tokens]
    for size in range(vocabulary.max_tokens, 1, -1):
        if len(lowered) < size:
            continue
        brand = vocabulary.compound.get(" ".join(lowered[:size]))
        if brand is not None:
            return brand
    if lowered[0] in vocabulary.single:
        return tokens[0]
    return None


def source_record_id(file_name: str, index: int) -> str:
    """Identificador estable: la fuente no publica uno, se usa su posición."""

    return f"{Path(file_name).stem}#{index}"


def source_stale_since(source: dict[str, Any]) -> str:
    """Corte general declarado por la fuente, en formato YYYY-MM.

    No es la fecha del dato más reciente por categoría: la fuente solo
    declara que está «desactualizada desde» ese mes.
    """

    notes = str(source.get("notes") or "")
    match = SOURCE_DATE.search(notes)
    if match is None:
        raise RuntimeError(
            "la fuente no declara una fecha de corte en sus notas"
        )
    month = SPANISH_MONTHS[match.group(1).lower()]
    return f"{match.group(2)}-{month:02d}"


def validate_source(source: dict[str, Any], copy_hash: str) -> None:
    """Exige aprobación explícita y huella SHA-256 coincidente."""

    if source.get("approved_for_load") is not True:
        raise RuntimeError(
            f"la fuente {source.get('id')} no está aprobada para carga"
        )
    if source.get("hash_algorithm") != "sha256":
        raise RuntimeError(
            f"la fuente {source.get('id')} no usa el algoritmo de huella soportado"
        )
    expected = source.get("hash")
    if not expected:
        raise RuntimeError(f"la fuente {source.get('id')} no tiene huella")
    if copy_hash != expected:
        raise RuntimeError(
            f"la huella de la copia de {source.get('id')} no coincide con la aprobada"
        )


def _text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _positive_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    if not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value) or value <= 0:
        return None
    if float(value) != int(value):
        return None
    return int(value)


def _pair(value: Any) -> tuple[int, int] | None:
    if (
        isinstance(value, (list, tuple))
        and len(value) >= 2
        and all(
            isinstance(item, (int, float)) and not isinstance(item, bool)
            for item in value[:2]
        )
    ):
        return int(value[0]), int(value[1])
    return None


def map_cpu_specs(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "socket": None,
        "tdp_w": _positive_int(row.get("tdp")),
        "integrated_graphics": _text(row.get("graphics")),
    }


def _motherboard_form_factor(value: Any) -> str | None:
    text = _text(value)
    if text is None:
        return None
    try:
        return MB_FORM_FACTORS[text]
    except KeyError as error:
        raise ValueError(f"form_factor desconocido: {text!r}") from error


def map_motherboard_specs(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "socket": _text(row.get("socket")),
        "memory_type": None,
        "form_factor": _motherboard_form_factor(row.get("form_factor")),
        "memory_slots": _positive_int(row.get("memory_slots")),
        "max_memory_gb": _positive_int(row.get("max_memory")),
        "m2_slots": None,
        "sata_ports": None,
    }


def map_memory_specs(row: dict[str, Any]) -> dict[str, Any]:
    speed = _pair(row.get("speed"))
    modules = _pair(row.get("modules"))
    memory_type = MEMORY_TYPES.get(speed[0]) if speed else None
    module_count = modules[0] if modules and modules[0] > 0 else None
    capacity = (
        modules[0] * modules[1]
        if modules and modules[0] > 0 and modules[1] > 0
        else None
    )
    return {
        "memory_type": memory_type,
        "module_count": module_count,
        "capacity_gb": capacity,
        "speed_mhz": speed[1] if speed and speed[1] > 0 else None,
        "lighting": None,
    }


def map_gpu_specs(row: dict[str, Any]) -> dict[str, Any]:
    chipset = _text(row.get("chipset"))
    manufacturer = (
        GPU_VENDOR_PREFIXES.get(chipset.split()[0].lower())
        if chipset
        else None
    )
    return {
        "chip_manufacturer": manufacturer,
        "length_mm": _positive_int(row.get("length")),
        "power_consumption_w": None,
    }


def map_case_specs(row: dict[str, Any]) -> dict[str, Any]:  # noqa: ARG001
    return {
        "supported_motherboard_form_factors": None,
        "max_gpu_length_mm": None,
        "max_cooler_height_mm": None,
        "supported_radiators_mm": None,
    }


def map_psu_specs(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "wattage_w": _positive_int(row.get("wattage")),
        "efficiency_certification": _text(row.get("efficiency")),
    }


def map_cooler_specs(row: dict[str, Any]) -> dict[str, Any]:
    size = _positive_int(row.get("size"))
    return {
        "cooler_type": "liquid" if size is not None else None,
        "air_height_mm": None,
        "radiator_size_mm": size,
        "supported_sockets": None,
    }


def _storage_interface(value: Any) -> str | None:
    text = _text(value)
    if text is None:
        return None
    lowered = text.lower()
    if lowered.startswith("m.2 sata") or lowered.startswith("sata"):
        return "sata"
    if lowered.startswith("m.2 pcie"):
        return "nvme"
    if lowered.startswith("sas"):
        return "sas"
    if lowered.startswith("pcie"):
        return "pcie"
    if lowered.startswith("msata"):
        return "msata"
    if lowered.startswith("u.2"):
        return "u2"
    if lowered.startswith("pata"):
        return "pata"
    raise ValueError(f"interface desconocida: {text!r}")


def _storage_form_factor(value: Any) -> str | None:
    text = _text(value)
    if text is None:
        return None
    lowered = text.lower()
    if lowered.startswith("m.2"):
        return "m2"
    if lowered == "msata":
        return "msata"
    if lowered == "pcie":
        return "pcie"
    if lowered in {"2.5", "3.5"}:
        return lowered
    raise ValueError(f"form_factor desconocido: {text!r}")


def map_storage_specs(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "interface": _storage_interface(row.get("interface")),
        "form_factor": _storage_form_factor(row.get("form_factor")),
    }


def load_brand_vocabulary(root: Path = DEFAULT_ROOT) -> BrandVocabulary:
    """Carga el vocabulario de marcas; sin él no se puede asignar marca."""

    payload = json.loads((Path(root) / BRANDS_PATH).read_text(encoding="utf-8"))
    single = frozenset(
        str(token).strip().lower()
        for token in payload.get("single", [])
        if str(token).strip()
    )
    compound = {
        str(prefix).strip().lower(): str(brand).strip()
        for prefix, brand in payload.get("compound", {}).items()
        if str(prefix).strip() and str(brand).strip()
    }
    if not single and not compound:
        raise RuntimeError(f"el vocabulario de marcas está vacío: {BRANDS_PATH}")
    max_tokens = max(
        (len(prefix.split()) for prefix in compound), default=1
    )
    return BrandVocabulary(
        version=int(payload.get("version", 0)),
        single=single,
        compound=compound,
        max_tokens=max_tokens,
    )


def _load_source(root: Path) -> dict[str, Any]:
    payload = json.loads((root / "fuentes.json").read_text(encoding="utf-8"))
    source = next(
        (
            item
            for item in payload.get("sources", [])
            if item.get("id") == SOURCE_ID
        ),
        None,
    )
    if source is None:
        raise RuntimeError(f"fuentes.json no registra la fuente {SOURCE_ID}")

    copy_path = root / source["path"]
    copy_hash, copy_scope = hash_copy(SOURCE_ID, copy_path)
    validate_source(source, copy_hash)
    if source.get("hash_scope") != copy_scope:
        raise RuntimeError(
            f"el alcance de la huella de {SOURCE_ID} no coincide con la copia"
        )
    return source


def _datetime(value: Any) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def _upsert_source(conn: psycopg.Connection, source: dict[str, Any]) -> int:
    values = (
        source.get("id"),
        source.get("name"),
        source.get("source_url"),
        source.get("license"),
        source.get("license_obligations"),
        source.get("license_verification"),
        source.get("hash"),
        source.get("version"),
        _datetime(source.get("downloaded_at")),
        source.get("state"),
        source.get("format"),
        _datetime(source.get("registered_at")),
        source.get("license_detail"),
        source.get("license_url"),
        source.get("license_observed"),
        source.get("license_observed_url"),
        source.get("approved_for_load"),
        source.get("hash_algorithm"),
        source.get("hash_scope"),
        source.get("path"),
        source.get("commit"),
        source.get("notes"),
        source.get("reason"),
    )
    columns = (
        "code",
        "name",
        "source_url",
        "license",
        "license_obligations",
        "license_verification",
        "hash",
        "version",
        "downloaded_at",
        "state",
        "format",
        "registered_at",
        "license_detail",
        "license_url",
        "license_observed",
        "license_observed_url",
        "approved_for_load",
        "hash_algorithm",
        "hash_scope",
        "path",
        "commit_sha",
        "notes",
        "reason",
    )
    updates = ", ".join(
        f"{column} = EXCLUDED.{column}"
        for column in columns
        if column != "code"
    )
    sql = (
        f"INSERT INTO data_sources ({', '.join(columns)}) "
        f"VALUES ({', '.join(['%s'] * len(columns))}) "
        f"ON CONFLICT (code) DO UPDATE SET {updates} "
        "RETURNING id"
    )
    with conn.cursor() as cursor:
        cursor.execute(sql, values)
        return int(cursor.fetchone()[0])


def _chunks(items: Sequence[Any], size: int) -> Iterable[Sequence[Any]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


def _build_records(
    root: Path,
    vocabulary: BrandVocabulary,
) -> tuple[
    list[ComponentRecord],
    dict[str, int],
    Counter[str],
    list[BrandUnknown],
]:
    records: list[ComponentRecord] = []
    source_rows: dict[str, int] = {}
    discarded: Counter[str] = Counter()
    unknown: list[BrandUnknown] = []
    for spec in CATEGORY_SPECS:
        path = root / JSON_DIR / spec.file
        rows = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(rows, list):
            raise RuntimeError(f"{path} no contiene una lista de piezas")
        source_rows[spec.category] = len(rows)
        mapper = MAPPERS[spec.category]
        for index, row in enumerate(rows):
            name = clean_raw(row.get("name")) if row.get("name") else ""
            if not name:
                discarded[spec.category] += 1
                continue
            brand = component_brand(name, vocabulary)
            if brand is None:
                unknown.append(
                    BrandUnknown(
                        category=spec.category,
                        record_id=source_record_id(spec.file, index),
                        name=name,
                    )
                )
                continue
            records.append(
                ComponentRecord(
                    category=spec.category,
                    brand=brand,
                    name=name,
                    price=parse_price(row.get("price")),
                    record_id=source_record_id(spec.file, index),
                    specs=mapper(row),
                )
            )
    return records, source_rows, discarded, unknown


def _insert_components(
    conn: psycopg.Connection,
    source_id: int,
    records: Sequence[ComponentRecord],
) -> dict[str, int]:
    ids: dict[str, int] = {}
    for chunk in _chunks(records, CHUNK_SIZE):
        placeholders = ", ".join(["(%s, %s, %s, %s, %s, %s)"] * len(chunk))
        sql = (
            "INSERT INTO components "
            "(category, brand, name, reference_price, source_id, source_record_id) "
            f"VALUES {placeholders} "
            "ON CONFLICT (source_id, source_record_id) DO UPDATE SET "
            "category = EXCLUDED.category, "
            "brand = EXCLUDED.brand, "
            "name = EXCLUDED.name, "
            "reference_price = EXCLUDED.reference_price "
            "RETURNING id, source_record_id"
        )
        params: list[Any] = []
        for record in chunk:
            params.extend(
                (
                    record.category,
                    record.brand,
                    record.name,
                    record.price,
                    source_id,
                    record.record_id,
                )
            )
        with conn.cursor() as cursor:
            cursor.execute(sql, params)
            for component_id, record_id in cursor.fetchall():
                ids[record_id] = int(component_id)
    return ids


def _insert_specs(
    conn: psycopg.Connection,
    records: Sequence[ComponentRecord],
    ids: dict[str, int],
) -> None:
    for spec in CATEGORY_SPECS:
        rows = [record for record in records if record.category == spec.category]
        if not rows:
            continue
        columns = ("component_id", *spec.columns)
        updates = ", ".join(
            f"{column} = EXCLUDED.{column}" for column in spec.columns
        )
        for chunk in _chunks(rows, CHUNK_SIZE):
            placeholders = ", ".join(
                [f"({', '.join(['%s'] * len(columns))})"] * len(chunk)
            )
            sql = (
                f"INSERT INTO {spec.table} ({', '.join(columns)}) "
                f"VALUES {placeholders} "
                f"ON CONFLICT (component_id) DO UPDATE SET {updates}"
            )
            params: list[Any] = []
            for record in chunk:
                params.append(ids[record.record_id])
                params.extend(record.specs[column] for column in spec.columns)
            with conn.cursor() as cursor:
                cursor.execute(sql, params)


def _scalar(conn: psycopg.Connection, sql: str, params: Sequence[Any]) -> int:
    with conn.cursor() as cursor:
        cursor.execute(sql, params)
        return int(cursor.fetchone()[0])


def _category_counts(
    conn: psycopg.Connection, source_id: int, spec: CategorySpec
) -> dict[str, Any]:
    loaded = _scalar(
        conn,
        "SELECT count(*) FROM components "
        "WHERE source_id = %s AND category = %s",
        (source_id, spec.category),
    )
    with_price = _scalar(
        conn,
        "SELECT count(*) FROM components "
        "WHERE source_id = %s AND category = %s "
        "AND reference_price IS NOT NULL",
        (source_id, spec.category),
    )
    missing_fields: list[str] = []
    for field_id, column in spec.fields:
        non_null = _scalar(
            conn,
            f"SELECT count(*) FROM {spec.table} s "
            "JOIN components c ON c.id = s.component_id "
            "WHERE c.source_id = %s AND c.category = %s "
            f"AND s.{column} IS NOT NULL",
            (source_id, spec.category),
        )
        if non_null == 0:
            missing_fields.append(field_id)
    if spec.connector_field is not None:
        connectors = _scalar(
            conn,
            "SELECT count(*) FROM component_power_connectors pc "
            "JOIN components c ON c.id = pc.component_id "
            "WHERE c.source_id = %s AND c.category = %s",
            (source_id, spec.category),
        )
        if connectors == 0:
            missing_fields.append(spec.connector_field)

    conditions = [
        f"s.{column} IS NOT NULL" for column in spec.columns
    ]
    if spec.connector_field is not None:
        conditions.append(
            "EXISTS (SELECT 1 FROM component_power_connectors pc "
            "WHERE pc.component_id = c.id)"
        )
    complete = _scalar(
        conn,
        f"SELECT count(*) FROM components c "
        f"JOIN {spec.table} s ON s.component_id = c.id "
        "WHERE c.source_id = %s AND c.category = %s AND "
        + " AND ".join(conditions),
        (source_id, spec.category),
    )
    return {
        "loaded": loaded,
        "with_price": with_price,
        "complete_compatibility": complete,
        "missing_fields": missing_fields,
    }


def build_report(
    conn: psycopg.Connection,
    root: Path,
    source: dict[str, Any],
    source_rows: dict[str, int],
    discarded: Counter[str],
    unknown: Sequence[BrandUnknown],
    vocabulary: BrandVocabulary,
    source_id: int,
) -> dict[str, Any]:
    """Resumen de la carga, calculado desde la base y la fuente congelada."""

    cutoff = source_stale_since(source)
    categories: list[dict[str, Any]] = []
    for spec in CATEGORY_SPECS:
        counts = _category_counts(conn, source_id, spec)
        categories.append(
            {
                "category": spec.category,
                "label": spec.label,
                "source_file": spec.file,
                "source_rows": source_rows[spec.category],
                "loaded": counts["loaded"],
                "discarded": discarded[spec.category],
                "brand_unknown": sum(
                    1 for item in unknown if item.category == spec.category
                ),
                "with_price": counts["with_price"],
                "complete_compatibility": counts["complete_compatibility"],
                "missing_fields": counts["missing_fields"],
                "latest_data_date": None,
                "latest_data_date_status": "unknown",
            }
        )

    totals = {
        "source_rows": sum(source_rows.values()),
        "loaded": sum(item["loaded"] for item in categories),
        "discarded": sum(item["discarded"] for item in categories),
        "with_price": sum(item["with_price"] for item in categories),
        "complete_compatibility": sum(
            item["complete_compatibility"] for item in categories
        ),
    }

    return {
        "schema": "1.5",
        "title": "Carga del catálogo de pcpart",
        "source": {
            "id": source.get("id"),
            "name": source.get("name"),
            "citation": source.get("cita_informe"),
            "license": source.get("license"),
            "license_verification": source.get("license_verification"),
            "license_obligations": source.get("license_obligations"),
            "authorization": source.get("authorization"),
            "hash": source.get("hash"),
            "hash_algorithm": source.get("hash_algorithm"),
            "hash_scope": source.get("hash_scope"),
            "version": source.get("version"),
            "downloaded_at": source.get("downloaded_at"),
            "state": source.get("state"),
            "approved_for_load": source.get("approved_for_load"),
            "excluded": ["specs-tpu"],
        },
        "data_cutoff": {
            "stale_since": cutoff,
            "covers_pieces_after": False,
            "per_category_dates": False,
            "note": source.get("notes"),
        },
        "brands": {
            "vocabulary": BRANDS_PATH.as_posix(),
            "version": vocabulary.version,
            "resolved": sum(item["loaded"] for item in categories),
            "unknown": len(unknown),
        },
        "categories": categories,
        "totals": totals,
        "notes": [
            "Conteos por categoría comparados con la copia congelada; "
            "cualquier descarte queda documentado.",
            "Marca resuelta solo con el vocabulario versionado "
            f"{BRANDS_PATH.as_posix()}; un token sin evidencia no se "
            "inventa. Como components.brand es TEXT NOT NULL, una marca "
            "desconocida detiene la carga (datos/ no altera el esquema).",
            "La fuente no publica fecha por pieza ni por categoría: "
            "latest_data_date queda desconocida (null). El corte general "
            "«desactualizado desde» va separado en data_cutoff.stale_since.",
            "Precio faltante = NULL; nunca cero.",
            "Un campo sin dato queda NULL (no verificable): no se infiere ni "
            "se completa con otras fuentes.",
            "specs-tpu no se descargó ni se usó en esta carga.",
            "No se puebla component_aliases: 1.3 ya publica la tabla de alias "
            "y su identidad de GPU es de chip, no de producto. Queda para el "
            "consumo de la API.",
        ],
    }


def load_catalog(
    conn: psycopg.Connection, root: Path = DEFAULT_ROOT
) -> dict[str, Any]:
    """Carga la copia aprobada de pcpart; no confirma la transacción."""

    root = Path(root)
    source = _load_source(root)
    vocabulary = load_brand_vocabulary(root)
    records, source_rows, discarded, unknown = _build_records(
        root, vocabulary
    )
    if unknown:
        raise UnknownBrandError(unknown)
    source_id = _upsert_source(conn, source)
    ids = _insert_components(conn, source_id, records)
    _insert_specs(conn, records, ids)
    return build_report(
        conn,
        root,
        source,
        source_rows,
        discarded,
        unknown,
        vocabulary,
        source_id,
    )


def _write_report(report: dict[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Carga el catálogo congelado de pcpart en PostgreSQL."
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
        "--report",
        type=Path,
        default=None,
        help="Ruta del informe de salida (por defecto, datos/informes/...).",
    )
    args = parser.parse_args(argv)
    if not args.database_url:
        parser.error("falta --database-url o la variable DATABASE_URL")

    root = args.root.resolve()
    try:
        with psycopg.connect(args.database_url) as conn:
            report = load_catalog(conn, root)
    except UnknownBrandError as error:
        print(f"Bloqueo de carga: {error}", file=sys.stderr)
        return 2

    output = args.report or root / REPORT_PATH
    _write_report(report, output)
    totals = report["totals"]
    print(
        f"Catálogo cargado: {totals['loaded']} piezas "
        f"({totals['with_price']} con precio), "
        f"{totals['discarded']} descartes. Informe en {output}"
    )
    for item in report["categories"]:
        print(
            f"{item['label']}: {item['loaded']} piezas, "
            f"{item['with_price']} con precio, "
            f"{item['complete_compatibility']} con compatibilidad completa"
        )
    print(
        "Fecha del dato más reciente por categoría: desconocida "
        "(la fuente no publica fecha por pieza ni por categoría)"
    )
    print(
        "Corte general de la fuente: desactualizado desde "
        f"{report['data_cutoff']['stale_since']} "
        "(las piezas posteriores no están en el catálogo)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
