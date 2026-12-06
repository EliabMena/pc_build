"""Auditoría de cobertura de campos de compatibilidad (spec 1.2).

Lee únicamente la copia congelada de `pcpart` y mide, por categoría, qué
porcentaje de piezas tiene cada campo crítico. No descarga fuentes, no crea
datos y no completa valores: las reglas de inferencia están declaradas en el
informe y solo usan información ya presente en el catálogo.

Uso:
    uv run python -m pc_builder_data.cobertura
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
JSON_DIR = Path("congelado") / "pcpart" / "data" / "json"
REPORT_PATH = Path("informes") / "1.2-cobertura-compatibilidad.json"
LOW_COVERAGE_PCT = 90.0

Row = dict[str, Any]
Extractor = Callable[[Row], Any]


def _filled(value: Any) -> bool:
    """Indica si un valor de la fuente es utilizable."""

    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, tuple, dict, set)):
        return bool(value)
    return True


def _value(key: str) -> Extractor:
    def extract(row: Row) -> Any:
        value = row.get(key)
        return value if _filled(value) else None

    return extract


def _integrated_graphics(row: Row) -> Any:
    value = row.get("graphics")
    if _filled(value):
        return value
    return "sin gráficos integrados"


def _graphics_present(row: Row) -> Any:
    value = row.get("graphics")
    return value if _filled(value) else None


def _to_pair(value: Any) -> tuple[int, int] | None:
    if (
        isinstance(value, list)
        and len(value) >= 2
        and all(isinstance(item, (int, float)) for item in value[:2])
    ):
        return int(value[0]), int(value[1])
    return None


def _memory_type(row: Row) -> Any:
    pair = _to_pair(row.get("speed"))
    if pair is None:
        return None
    generation = pair[0]
    return {2: "DDR2", 3: "DDR3", 4: "DDR4", 5: "DDR5"}.get(generation)


def _memory_module_count(row: Row) -> Any:
    pair = _to_pair(row.get("modules"))
    return pair[0] if pair else None


def _memory_capacity_gb(row: Row) -> Any:
    pair = _to_pair(row.get("modules"))
    if pair is None or pair[0] <= 0 or pair[1] <= 0:
        return None
    return pair[0] * pair[1]


def _memory_speed_mhz(row: Row) -> Any:
    pair = _to_pair(row.get("speed"))
    return pair[1] if pair else None


GPU_VENDOR_PREFIXES = {
    "geforce": "NVIDIA",
    "quadro": "NVIDIA",
    "rtx": "NVIDIA",
    "titan": "NVIDIA",
    "t1000": "NVIDIA",
    "t400": "NVIDIA",
    "t600": "NVIDIA",
    "nvs": "NVIDIA",
    "radeon": "AMD",
    "firepro": "AMD",
    "vega": "AMD",
    "firegl": "AMD",
    "arc": "Intel",
}


def _gpu_chip_manufacturer(row: Row) -> Any:
    chipset = row.get("chipset")
    if not isinstance(chipset, str) or not chipset.strip():
        return None
    return GPU_VENDOR_PREFIXES.get(chipset.split()[0].lower())


def _case_supported_formats(row: Row) -> Any:
    case_type = row.get("type")
    if not isinstance(case_type, str):
        return None
    case_type = case_type.strip()
    if case_type == "HTPC":
        return None
    if case_type.startswith("ATX "):
        return ["ATX", "Micro ATX", "Mini ITX"]
    if case_type.startswith("MicroATX "):
        return ["Micro ATX", "Mini ITX"]
    if case_type.startswith("Mini ITX "):
        return ["Mini ITX"]
    return None


def _cooler_type(row: Row) -> Any:
    size = row.get("size")
    if isinstance(size, (int, float)) and size > 0:
        return "liquid"
    if not _filled(size):
        return "air"
    return None


def _absent(row: Row) -> Any:  # noqa: ARG001 - campo inexistente
    return None


@dataclass(frozen=True)
class FieldSpec:
    """Campo crítico del spec 1.2 y cómo se obtiene del catálogo."""

    id: str
    label: str
    description: str
    source_field: str | None
    extract: Extractor
    rule: str | None = None
    direct: Extractor | None = None
    confidence: str | None = None
    notes: str = ""
    decision: str | None = None
    applicable_to: str | None = None
    applicable: Callable[[Row], bool] | None = None


@dataclass(frozen=True)
class CategorySpec:
    id: str
    label: str
    file: str
    fields: tuple[FieldSpec, ...]
    notes: str = ""


CPU_FIELDS = (
    FieldSpec(
        id="socket",
        label="Socket",
        description="Socket físico del procesador.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo de socket en el catálogo. La microarquitectura no "
            "lo determina de forma única: Intel reutilizó LGA1151 en "
            "generaciones incompatibles y AMD usa AM4 y AM5 en la misma familia "
            "Ryzen. Hace falta una fuente adicional o una tabla manual aprobada."
        ),
    ),
    FieldSpec(
        id="tdp",
        label="Consumo (TDP)",
        description="TDP declarado en vatios.",
        source_field="tdp",
        extract=_value("tdp"),
    ),
    FieldSpec(
        id="integrated_graphics",
        label="Gráficos integrados",
        description="Modelo de gráficos integrados o ausencia de ellos.",
        source_field="graphics",
        extract=_integrated_graphics,
        direct=_graphics_present,
        rule=(
            "Si `graphics` está vacío, la CPU no tiene gráficos integrados; si "
            "tiene valor, ese valor es el modelo. Se comprobó que las CPU Intel "
            "con sufijo F/KF y las AMD sin gráficos aparecen vacías."
        ),
        confidence="media",
        notes=(
            "La lectura de vacío como «sin gráficos» es una convención del "
            "catálogo, no un campo explícito. Debe validarse en 1.4/1.5."
        ),
    ),
)

MOTHERBOARD_FIELDS = (
    FieldSpec(
        id="socket",
        label="Socket",
        description="Socket de la placa madre.",
        source_field="socket",
        extract=_value("socket"),
    ),
    FieldSpec(
        id="memory_type",
        label="Tipo de memoria",
        description="Generación de memoria que admite la placa (DDR3/DDR4/DDR5).",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo. Deducirlo del socket no es determinista: LGA1700 "
            "admite placas DDR4 y DDR5 (681 piezas, 13,7 %). Hace falta una "
            "tabla manual aprobada o una fuente adicional del registro de 1.1."
        ),
    ),
    FieldSpec(
        id="form_factor",
        label="Formato",
        description="Formato de la placa (ATX, Micro ATX, Mini ITX, etc.).",
        source_field="form_factor",
        extract=_value("form_factor"),
    ),
    FieldSpec(
        id="memory_slots",
        label="Ranuras de RAM",
        description="Número de ranuras de memoria.",
        source_field="memory_slots",
        extract=_value("memory_slots"),
    ),
    FieldSpec(
        id="max_memory",
        label="Capacidad máxima",
        description="Capacidad máxima de memoria en GB.",
        source_field="max_memory",
        extract=_value("max_memory"),
    ),
    FieldSpec(
        id="m2_slots",
        label="Ranuras M.2",
        description="Número de ranuras M.2.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo ni relación derivable de `form_factor`, "
            "`memory_slots` o `max_memory`."
        ),
    ),
    FieldSpec(
        id="sata_ports",
        label="Puertos SATA",
        description="Número de puertos SATA.",
        source_field=None,
        extract=_absent,
        notes="No existe campo ni relación derivable del resto de columnas.",
    ),
)

MEMORY_FIELDS = (
    FieldSpec(
        id="type",
        label="Tipo",
        description="Generación de memoria (DDR3/DDR4/DDR5).",
        source_field=None,
        extract=_memory_type,
        rule=(
            "`speed` es [generación, MHz]: 2→DDR2, 3→DDR3, 4→DDR4, 5→DDR5. "
            "Los valores escalares o fuera de rango quedan sin verificar."
        ),
        confidence="alta",
        notes="La convención se comprobó contra el CSV de ejemplo (p. ej. «5,6000»).",
    ),
    FieldSpec(
        id="module_count",
        label="Número de módulos",
        description="Cantidad de módulos del kit.",
        source_field="modules",
        extract=_memory_module_count,
        notes="`modules` es [cantidad, GB por módulo]; se usa el primer elemento.",
    ),
    FieldSpec(
        id="capacity_gb",
        label="Capacidad",
        description="Capacidad total del kit en GB.",
        source_field="modules",
        extract=_memory_capacity_gb,
        notes="Capacidad = cantidad × GB por módulo.",
    ),
    FieldSpec(
        id="speed_mhz",
        label="Velocidad",
        description="Velocidad de memoria en MHz.",
        source_field="speed",
        extract=_memory_speed_mhz,
        notes=(
            "`speed` es [generación, MHz]; se usa el segundo elemento. Cuatro "
            "piezas tienen `speed` escalar (sin generación) y quedan sin "
            "verificar."
        ),
    ),
    FieldSpec(
        id="lighting",
        label="Iluminación",
        description="Presencia de iluminación RGB.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo. El nombre menciona RGB en el 20,5 % de las piezas, "
            "pero la ausencia de la palabra no permite afirmar que no tenga "
            "iluminación. No se usa en las reglas mínimas de 2.4."
        ),
    ),
)

VIDEO_CARD_FIELDS = (
    FieldSpec(
        id="chip_manufacturer",
        label="Fabricante del chip",
        description="Fabricante del chip gráfico (NVIDIA, AMD, Intel).",
        source_field=None,
        extract=_gpu_chip_manufacturer,
        rule=(
            "Prefijo de `chipset`: GeForce/Quadro/RTX/Titan/T*/NVS→NVIDIA; "
            "Radeon/FirePro/Vega/FireGL→AMD; Arc→Intel."
        ),
        confidence="alta",
        notes="La regla es léxica y cubre todos los prefijos presentes en la copia congelada.",
    ),
    FieldSpec(
        id="length_mm",
        label="Longitud",
        description="Longitud de la tarjeta en milímetros.",
        source_field="length",
        extract=_value("length"),
        notes="Hay 660 piezas sin longitud; para ellas la regla 5 de 2.4 no es verificable.",
    ),
    FieldSpec(
        id="power_consumption_w",
        label="Consumo",
        description="Consumo de la tarjeta en vatios.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo de TDP. No se deduce de `chipset` sin una fuente de "
            "especificaciones del registro de 1.1."
        ),
    ),
    FieldSpec(
        id="power_connectors",
        label="Conectores de energía",
        description="Conectores de alimentación que requiere la tarjeta.",
        source_field=None,
        extract=_absent,
        notes="No existe campo ni relación derivable de longitud, memoria o chipset.",
    ),
)

CASE_FIELDS = (
    FieldSpec(
        id="supported_motherboard_form_factors",
        label="Formatos de placa admitidos",
        description="Formatos de placa madre que caben en el gabinete.",
        source_field=None,
        extract=_case_supported_formats,
        rule=(
            "Clase de `type`: ATX *→{ATX, Micro ATX, Mini ITX}; MicroATX *→"
            "{Micro ATX, Mini ITX}; Mini ITX *→{Mini ITX}. HTPC queda sin "
            "verificar. No se afirma soporte de EATX/XL ATX/SSI EEB."
        ),
        confidence="media",
        notes=(
            "Es una inferencia por clase de gabinete, no un listado del "
            "fabricante. Los 142 gabinetes HTPC (2,14 %) quedan sin verificar."
        ),
    ),
    FieldSpec(
        id="max_gpu_length_mm",
        label="Longitud máxima de GPU",
        description="Longitud máxima de tarjeta gráfica admitida.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo. `external_volume` e `internal_35_bays` no "
            "determinan la longitud máxima de GPU."
        ),
    ),
    FieldSpec(
        id="max_cooler_height_mm",
        label="Altura máxima de cooler",
        description="Altura máxima de cooler de aire admitida.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo. `external_volume` e `internal_35_bays` no "
            "determinan la altura máxima de cooler."
        ),
    ),
    FieldSpec(
        id="supported_radiators",
        label="Radiadores admitidos",
        description="Tamaños de radiador de refrigeración líquida admitidos.",
        source_field=None,
        extract=_absent,
        notes="No existe campo ni relación derivable del tipo o volumen del gabinete.",
    ),
)

POWER_SUPPLY_FIELDS = (
    FieldSpec(
        id="wattage",
        label="Potencia",
        description="Potencia nominal en vatios.",
        source_field="wattage",
        extract=_value("wattage"),
    ),
    FieldSpec(
        id="efficiency_certification",
        label="Certificación",
        description="Certificación de eficiencia (80 Plus y nivel).",
        source_field="efficiency",
        extract=_value("efficiency"),
        notes="410 fuentes (11,93 %) no declaran certificación.",
    ),
    FieldSpec(
        id="connectors",
        label="Conectores",
        description="Conectores de alimentación disponibles.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo. `modular` indica si los cables se desmontan, no "
            "cuántos conectores PCIe/SATA trae."
        ),
    ),
)

CPU_COOLER_FIELDS = (
    FieldSpec(
        id="type",
        label="Tipo",
        description="Refrigeración por aire o líquida.",
        source_field=None,
        extract=_cooler_type,
        rule=(
            "`size` con valor (120/140/240/280/360/420) = refrigeración líquida "
            "(medida del radiador); `size` vacío = refrigeración por aire."
        ),
        confidence="media",
        notes=(
            "La lectura de vacío como aire es una inferencia: la fuente no "
            "declara el tipo. Se comprobó que los modelos de aire conocidos no "
            "traen `size` y los de líquida sí."
        ),
    ),
    FieldSpec(
        id="air_height_mm",
        label="Altura (aire)",
        description="Altura del cooler de aire en milímetros.",
        source_field=None,
        extract=_absent,
        notes=(
            "No existe campo de altura. `size` solo describe radiadores de "
            "refrigeración líquida."
        ),
    ),
    FieldSpec(
        id="radiator_size_mm",
        label="Tamaño de radiador",
        description="Tamaño del radiador de refrigeración líquida en milímetros.",
        source_field="size",
        extract=_value("size"),
        decision="direct",
        applicable_to="liquid",
        applicable=lambda row: _cooler_type(row) == "liquid",
        notes=(
            "Solo aplica a refrigeración líquida: las 1.293 piezas líquidas "
            "tienen tamaño; las 1.558 de aire no tienen radiador. Su altura "
            "queda como no verificable."
        ),
    ),
    FieldSpec(
        id="supported_sockets",
        label="Sockets admitidos",
        description="Sockets de CPU compatibles con el cooler.",
        source_field=None,
        extract=_absent,
        notes="No existe campo. `rpm` y `size` no indican compatibilidad de socket.",
    ),
)

STORAGE_FIELDS = (
    FieldSpec(
        id="interface",
        label="Interfaz",
        description="Interfaz de la unidad (SATA, M.2 PCIe, etc.).",
        source_field="interface",
        extract=_value("interface"),
    ),
    FieldSpec(
        id="form_factor",
        label="Formato",
        description="Formato físico de la unidad (2.5, 3.5, M.2, etc.).",
        source_field="form_factor",
        extract=_value("form_factor"),
    ),
)

CATEGORIES: tuple[CategorySpec, ...] = (
    CategorySpec("cpu", "CPU", "cpu.json", CPU_FIELDS),
    CategorySpec("motherboard", "Placa madre", "motherboard.json", MOTHERBOARD_FIELDS),
    CategorySpec("memory", "RAM", "memory.json", MEMORY_FIELDS),
    CategorySpec("video_card", "GPU", "video-card.json", VIDEO_CARD_FIELDS),
    CategorySpec("case", "Gabinete", "case.json", CASE_FIELDS),
    CategorySpec("power_supply", "Fuente", "power-supply.json", POWER_SUPPLY_FIELDS),
    CategorySpec("cpu_cooler", "Cooler", "cpu-cooler.json", CPU_COOLER_FIELDS),
    CategorySpec(
        "storage",
        "Almacenamiento",
        "internal-hard-drive.json",
        STORAGE_FIELDS,
        notes=(
            "Se audita `internal-hard-drive`: es el almacenamiento que se monta "
            "dentro del equipo. `external-hard-drive` queda fuera del alcance."
        ),
    ),
)


def _pct(count: int, total: int) -> float:
    return round(100.0 * count / total, 2) if total else 0.0


def _decision(usable: int, inferred: int, total: int, override: str | None) -> str:
    if override:
        return override
    if usable >= total:
        return "infer" if inferred else "direct"
    if inferred:
        return "infer"
    return "not_verifiable"


def _measure_field(spec: FieldSpec, rows: Sequence[Row]) -> dict[str, Any]:
    total = len(rows)
    usable = sum(1 for row in rows if _filled(spec.extract(row)))
    if spec.rule is None:
        direct = usable
    elif spec.direct is not None:
        direct = sum(1 for row in rows if _filled(spec.direct(row)))
    else:
        direct = 0
    inferred = usable - direct
    missing = total - usable

    applicable_total: int | None = None
    applicable_coverage_pct: float | None = None
    if spec.applicable is not None:
        applicable_rows = [row for row in rows if spec.applicable(row)]
        applicable_total = len(applicable_rows)
        applicable_usable = sum(
            1 for row in applicable_rows if _filled(spec.extract(row))
        )
        applicable_coverage_pct = _pct(applicable_usable, applicable_total)

    effective_coverage = (
        applicable_coverage_pct
        if applicable_coverage_pct is not None
        else _pct(usable, total)
    )

    return {
        "id": spec.id,
        "label": spec.label,
        "description": spec.description,
        "source_field": spec.source_field,
        "total": total,
        "usable": usable,
        "direct": direct,
        "inferred": inferred,
        "missing": missing,
        "coverage_pct": _pct(usable, total),
        "direct_pct": _pct(direct, total),
        "inferred_pct": _pct(inferred, total),
        "missing_pct": _pct(missing, total),
        "decision": _decision(usable, inferred, total, spec.decision),
        "rule": spec.rule,
        "confidence": spec.confidence,
        "applicable_to": spec.applicable_to,
        "applicable_total": applicable_total,
        "applicable_coverage_pct": applicable_coverage_pct,
        "low_coverage": effective_coverage < LOW_COVERAGE_PCT,
        "notes": spec.notes,
    }


def load_rows(root: Path, file_name: str) -> list[Row]:
    path = root / JSON_DIR / file_name
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise RuntimeError(f"{path} no contiene una lista de piezas.")
    return payload


def _source_metadata(root: Path) -> dict[str, Any]:
    fuentes = json.loads((root / "fuentes.json").read_text(encoding="utf-8"))
    pcpart = next(
        source
        for source in fuentes.get("sources", [])
        if source.get("id") == "pcpart"
    )
    return {
        "id": "pcpart",
        "name": pcpart.get("name"),
        "commit": pcpart.get("commit"),
        "hash": pcpart.get("hash"),
        "path": JSON_DIR.as_posix(),
        "license": pcpart.get("license"),
        "license_verification": pcpart.get("license_verification"),
        "specs_tpu": (
            "No se descargó por instrucción expresa del usuario. No se revisó "
            "su licencia porque la fuente queda fuera de este informe; "
            "permanece bloqueada en fuentes.json. Este informe usa solo pcpart."
        ),
        "excluded": [
            "external-hard-drive (no se monta dentro del gabinete)",
            "case-fan, fan-controller y accesorios (no son campos de compatibilidad del spec)",
        ],
    }


def _field_index(categories: Sequence[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {
        f"{category['id']}.{field['id']}": field
        for category in categories
        for field in category["fields"]
    }


def _coverage(index: dict[str, dict[str, Any]], key: str) -> float:
    return float(index[key]["coverage_pct"])


def _rule_4_coverage(root: Path) -> tuple[float, dict[str, int]]:
    boards = load_rows(root, "motherboard.json")
    cases = load_rows(root, "case.json")
    supported = {"ATX", "Micro ATX", "Mini ITX"}
    eligible_boards = sum(
        1 for row in boards if row.get("form_factor") in supported
    )
    eligible_cases = sum(
        1 for row in cases if _case_supported_formats(row) is not None
    )
    total_pairs = len(boards) * len(cases)
    coverage = _pct(eligible_boards * eligible_cases, total_pairs)
    return coverage, {
        "boards_total": len(boards),
        "boards_eligible": eligible_boards,
        "cases_total": len(cases),
        "cases_eligible": eligible_cases,
    }


def _validator_rules(
    root: Path, index: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    rule_4, rule_4_counts = _rule_4_coverage(root)
    definitions = [
        {
            "id": 1,
            "rule": "Socket del CPU = socket de la placa.",
            "fields": ["cpu.socket", "motherboard.socket"],
            "coverage_pct": min(
                _coverage(index, "cpu.socket"),
                _coverage(index, "motherboard.socket"),
            ),
            "missing_data": ["cpu.socket"],
            "notes": (
                "La placa declara socket en el 100 % de las piezas, pero la CPU "
                "no tiene campo de socket. La regla no se puede evaluar."
            ),
        },
        {
            "id": 2,
            "rule": "Tipo de RAM (DDR4/DDR5) = el que admite la placa.",
            "fields": ["memory.type", "motherboard.memory_type"],
            "coverage_pct": min(
                _coverage(index, "memory.type"),
                _coverage(index, "motherboard.memory_type"),
            ),
            "missing_data": ["motherboard.memory_type"],
            "notes": (
                "El tipo de la RAM se deriva de `speed` en el 99,97 % de las "
                "piezas, pero la placa no declara qué generación admite."
            ),
        },
        {
            "id": 3,
            "rule": (
                "Módulos ≤ ranuras de la placa; capacidad total ≤ máximo de la "
                "placa."
            ),
            "fields": [
                "memory.module_count",
                "motherboard.memory_slots",
                "memory.capacity_gb",
                "motherboard.max_memory",
            ],
            "coverage_pct": min(
                _coverage(index, "memory.module_count"),
                _coverage(index, "motherboard.memory_slots"),
                _coverage(index, "memory.capacity_gb"),
                _coverage(index, "motherboard.max_memory"),
            ),
            "missing_data": [],
            "notes": "Los cuatro datos existen para todas las piezas.",
        },
        {
            "id": 4,
            "rule": "Formato de la placa admitido por el gabinete.",
            "fields": [
                "motherboard.form_factor",
                "case.supported_motherboard_form_factors",
            ],
            "coverage_pct": rule_4,
            "missing_data": [
                "motherboard.form_factor distinto de ATX/Micro ATX/Mini ITX",
                "case.type = HTPC",
            ],
            "notes": (
                "Cobertura de pares placa-gabinete con inferencia por clase de "
                "gabinete. Quedan fuera las placas EATX/XL ATX/SSI EEB/SSI "
                "CEB/HPTX/Mini DTX/Thin Mini ITX/Flex ATX y los gabinetes "
                "HTPC. "
                f"Placas elegibles: {rule_4_counts['boards_eligible']}/"
                f"{rule_4_counts['boards_total']}; gabinetes elegibles: "
                f"{rule_4_counts['cases_eligible']}/"
                f"{rule_4_counts['cases_total']}."
            ),
        },
        {
            "id": 5,
            "rule": "Longitud de la GPU ≤ máximo del gabinete.",
            "fields": ["video_card.length_mm", "case.max_gpu_length_mm"],
            "coverage_pct": min(
                _coverage(index, "video_card.length_mm"),
                _coverage(index, "case.max_gpu_length_mm"),
            ),
            "missing_data": ["case.max_gpu_length_mm", "video_card.length_mm (660 piezas)"],
            "notes": (
                "La longitud de la GPU existe en el 90,05 % de las piezas, pero "
                "el gabinete no declara longitud máxima."
            ),
        },
        {
            "id": 6,
            "rule": (
                "Altura del cooler de aire ≤ máximo del gabinete; radiador "
                "admitido por el gabinete."
            ),
            "fields": [
                "cpu_cooler.air_height_mm",
                "cpu_cooler.radiator_size_mm",
                "case.max_cooler_height_mm",
                "case.supported_radiators",
            ],
            "coverage_pct": min(
                _coverage(index, "cpu_cooler.air_height_mm"),
                _coverage(index, "case.max_cooler_height_mm"),
                _coverage(index, "case.supported_radiators"),
            ),
            "missing_data": [
                "cpu_cooler.air_height_mm",
                "case.max_cooler_height_mm",
                "case.supported_radiators",
            ],
            "notes": (
                "El tamaño de radiador de las líquidas existe, pero el gabinete "
                "no declara qué radiadores admite ni qué altura de aire soporta."
            ),
        },
        {
            "id": 7,
            "rule": "Cooler compatible con el socket.",
            "fields": [
                "cpu_cooler.supported_sockets",
                "cpu.socket",
                "motherboard.socket",
            ],
            "coverage_pct": min(
                _coverage(index, "cpu_cooler.supported_sockets"),
                _coverage(index, "cpu.socket"),
                _coverage(index, "motherboard.socket"),
            ),
            "missing_data": ["cpu_cooler.supported_sockets", "cpu.socket"],
            "notes": (
                "El cooler no declara sockets admitidos y la CPU no declara "
                "socket; la placa sola no alcanza."
            ),
        },
        {
            "id": 8,
            "rule": (
                "Potencia de la fuente ≥ consumo estimado con margen de "
                "seguridad."
            ),
            "fields": [
                "power_supply.wattage",
                "cpu.tdp",
                "video_card.power_consumption_w",
            ],
            "coverage_pct": min(
                _coverage(index, "power_supply.wattage"),
                _coverage(index, "cpu.tdp"),
                _coverage(index, "video_card.power_consumption_w"),
            ),
            "missing_data": ["video_card.power_consumption_w"],
            "notes": (
                "La potencia de la fuente y el TDP del CPU existen al 100 %, "
                "pero la GPU no declara consumo. En configuraciones sin GPU el "
                "consumo estimado depende de 2.5, que aún no existe."
            ),
        },
        {
            "id": 9,
            "rule": "La fuente tiene los conectores que pide la GPU.",
            "fields": [
                "power_supply.connectors",
                "video_card.power_connectors",
            ],
            "coverage_pct": min(
                _coverage(index, "power_supply.connectors"),
                _coverage(index, "video_card.power_connectors"),
            ),
            "missing_data": [
                "power_supply.connectors",
                "video_card.power_connectors",
            ],
            "notes": "Ninguno de los dos lados declara conectores.",
        },
        {
            "id": 10,
            "rule": (
                "Unidades M.2 ≤ ranuras M.2; unidades SATA ≤ puertos SATA."
            ),
            "fields": [
                "motherboard.m2_slots",
                "motherboard.sata_ports",
                "storage.interface",
                "storage.form_factor",
            ],
            "coverage_pct": min(
                _coverage(index, "motherboard.m2_slots"),
                _coverage(index, "motherboard.sata_ports"),
                _coverage(index, "storage.interface"),
                _coverage(index, "storage.form_factor"),
            ),
            "missing_data": ["motherboard.m2_slots", "motherboard.sata_ports"],
            "notes": (
                "La unidad declara interfaz y formato, pero la placa no declara "
                "cuántas ranuras M.2 ni puertos SATA tiene."
            ),
        },
        {
            "id": 11,
            "rule": (
                "Sin GPU dedicada y CPU sin gráficos integrados → error «no "
                "habrá imagen»."
            ),
            "fields": ["cpu.integrated_graphics"],
            "coverage_pct": _coverage(index, "cpu.integrated_graphics"),
            "missing_data": [],
            "notes": (
                "Solo es verificable si se acepta la inferencia «graphics vacío "
                "= sin gráficos integrados». Sin esa inferencia, el 43,95 % de "
                "las CPU confirma gráficos y el 56,05 % queda sin verificar."
            ),
        },
    ]

    for definition in definitions:
        coverage = float(definition["coverage_pct"])
        if coverage >= 99.999:
            definition["status"] = "verifiable"
        elif coverage >= 50:
            definition["status"] = "mostly_verifiable"
        else:
            definition["status"] = "not_verifiable"
        definition["coverage_pct"] = round(coverage, 2)

    return definitions


def build_report(root: Path = DEFAULT_ROOT) -> dict[str, Any]:
    """Construye el informe de cobertura a partir de la copia congelada."""

    root = Path(root)
    categories: list[dict[str, Any]] = []
    for category in CATEGORIES:
        rows = load_rows(root, category.file)
        fields = [_measure_field(field, rows) for field in category.fields]
        categories.append(
            {
                "id": category.id,
                "label": category.label,
                "source_file": category.file,
                "piece_count": len(rows),
                "fields": fields,
                "notes": category.notes,
            }
        )

    index = _field_index(categories)
    rules = _validator_rules(root, index)

    low_coverage = [
        key for key, field in index.items() if field["low_coverage"]
    ]
    not_verifiable = [
        key for key, field in index.items() if field["decision"] == "not_verifiable"
    ]
    rules_not_verifiable = [
        rule["id"] for rule in rules if rule["coverage_pct"] < 50
    ]

    return {
        "schema": "1.2",
        "title": "Auditoría de cobertura de campos de compatibilidad",
        "source": _source_metadata(root),
        "methodology": {
            "unit": "pieza (una fila del JSON congelado de pcpart)",
            "coverage_definition": (
                "Porcentaje de piezas de la categoría con un valor utilizable "
                "para el campo, ya sea directo o mediante una regla de "
                "inferencia documentada. «No verificable» no significa "
                "compatible: significa que falta el dato."
            ),
            "low_coverage_threshold_pct": LOW_COVERAGE_PCT,
            "rounding": "dos decimales; los conteos son exactos",
            "notes": [
                "Solo se usa la copia congelada de pcpart; no se descargó ninguna otra fuente.",
                "No se completa ningún valor con datos externos ni con tablas manuales.",
                "Las reglas de inferencia usan únicamente información ya presente en el catálogo.",
            ],
        },
        "categories": categories,
        "validator_rules": rules,
        "summary": {
            "categories": len(categories),
            "fields": len(index),
            "low_coverage_threshold_pct": LOW_COVERAGE_PCT,
            "low_coverage_fields": low_coverage,
            "fields_with_unverifiable_values": not_verifiable,
            "fields_fully_missing": [
                key
                for key, field in index.items()
                if field["coverage_pct"] == 0.0
            ],
            "rules_total": len(rules),
            "rules_not_verifiable_for_majority": rules_not_verifiable,
            "rules_verifiable": [
                rule["id"] for rule in rules if rule["status"] == "verifiable"
            ],
            "rules_verifiable_with_inference": [11],
            "rules_mostly_verifiable": [
                rule["id"] for rule in rules if rule["status"] == "mostly_verifiable"
            ],
        },
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Genera el informe de cobertura de campos del spec 1.2."
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=DEFAULT_ROOT,
        help="Carpeta datos/ del proyecto (por defecto, la del paquete).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Ruta del JSON de salida (por defecto, datos/informes/...).",
    )
    args = parser.parse_args(argv)
    root = args.root.resolve()
    report = build_report(root)
    output = args.output or root / REPORT_PATH
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Informe escrito en {output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
