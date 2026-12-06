"""Asignación de ``model_key`` desde reglas en PostgreSQL (spec 1.7).

Las reglas viven en la tabla ``model_key_rules`` y se cambian en la base sin
tocar código. ``model_key/reglas.json`` solo siembra reglas cuando la tabla
está vacía (o cuando se pide explícitamente); una edición en PostgreSQL manda.

La asignación no crea ni altera tablas y no calcula compatibilidad, consumo ni
FPS: solo elige la representación visual. Toda pieza recibe un ``model_key``;
las que no tienen regla propia caen en el respaldo de su categoría y se
informan. Un dato faltante no se inventa ni se interpreta como valor negativo.

Uso:
    uv run python -m pc_builder_data.model_key --database-url "$DATABASE_URL"
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from pc_builder_data.carga import CATEGORY_SPECS

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
RULES_PATH = Path("model_key") / "reglas.json"
REPORT_PATH = Path("informes") / "1.7-asignacion-model-key.json"
CATEGORY_FIELDS = {
    spec.category: frozenset({"brand", *spec.columns})
    for spec in CATEGORY_SPECS
}
CATEGORY_BY_ID = {spec.category: spec for spec in CATEGORY_SPECS}

# Campos que explican el respaldo en el informe. No deciden la asignación:
# solo agrupan las piezas que usaron la regla is_fallback.
REPORT_CONTEXT_FIELDS = {
    "cpu": ("brand",),
    "motherboard": ("brand",),
    "memory": ("lighting", "memory_type"),
    "gpu": ("chip_manufacturer",),
    "case": (),
    "psu": (),
    "cooler": ("cooler_type",),
    "storage": ("interface", "form_factor"),
}


@dataclass(frozen=True)
class ModelKeyRule:
    """Regla editable de la tabla ``model_key_rules``."""

    category: str
    priority: int
    condition: Mapping[str, object]
    model_key: str
    is_fallback: bool = False
    notes: str | None = None
    id: int | None = None


@dataclass(frozen=True)
class ComponentValues:
    """Pieza con los campos que pueden evaluar una regla."""

    component_id: int
    category: str
    values: Mapping[str, object]


@dataclass(frozen=True)
class ComponentAssignment:
    """Resultado de aplicar las reglas a una pieza."""

    component: ComponentValues
    rule: ModelKeyRule

    @property
    def model_key(self) -> str:
        return self.rule.model_key


class ModelKeyRulesError(RuntimeError):
    """Reglas ausentes, inválidas o incompletas."""


class UnassignedModelKeyError(RuntimeError):
    """Piezas que quedarían sin ``model_key``; no se inventa un modelo."""

    def __init__(self, missing: Sequence[ComponentValues]) -> None:
        self.missing = tuple(missing)
        categories = Counter(item.category for item in self.missing)
        total = len(self.missing)
        noun = "pieza quedaría" if total == 1 else "piezas quedarían"
        detail = ", ".join(
            f"{category}: {count}"
            for category, count in sorted(categories.items())
        )
        super().__init__(
            f"{total} {noun} sin model_key ({detail}). "
            "Agregue la regla que falte en model_key_rules; `datos/` no "
            "inventa un modelo ni deja piezas sin representación."
        )


def _scalar_condition_value(value: object) -> bool:
    return value is None or isinstance(value, (str, bool, int, float))


def _valid_condition_value(value: object) -> bool:
    if _scalar_condition_value(value):
        return True
    if isinstance(value, (list, tuple)):
        return bool(value) and all(
            _scalar_condition_value(item) for item in value
        )
    return False


def _sort_condition(condition: Mapping[str, object]) -> dict[str, object]:
    return {key: condition[key] for key in sorted(condition)}


def _validate_rules(
    rules: Sequence[ModelKeyRule],
    *,
    require_all_categories: bool,
) -> None:
    """Valida reglas antes de sembrar o asignar.

    Un campo de condición desconocido o una regla de respaldo con condición
    se rechazan: una regla mal escrita no debe asignar modelos en silencio.
    """

    seen: set[tuple[str, int]] = set()
    fallbacks: Counter[str] = Counter()
    categories: set[str] = set()
    for rule in rules:
        if rule.category not in CATEGORY_FIELDS:
            raise ModelKeyRulesError(
                f"categoría desconocida en model_key_rules: {rule.category!r}"
            )
        if (
            isinstance(rule.priority, bool)
            or not isinstance(rule.priority, int)
            or rule.priority < 0
        ):
            raise ModelKeyRulesError(
                f"prioridad inválida para {rule.category}: {rule.priority!r}"
            )
        key = (rule.category, rule.priority)
        if key in seen:
            raise ModelKeyRulesError(
                f"prioridad duplicada en {rule.category}: {rule.priority}"
            )
        seen.add(key)
        if not isinstance(rule.model_key, str) or not rule.model_key.strip():
            raise ModelKeyRulesError(
                f"model_key vacío para {rule.category} prioridad {rule.priority}"
            )
        if not isinstance(rule.condition, Mapping):
            raise ModelKeyRulesError(
                f"condición inválida para {rule.category} prioridad "
                f"{rule.priority}: debe ser un objeto"
            )
        categories.add(rule.category)
        if rule.is_fallback:
            fallbacks[rule.category] += 1
            if rule.condition:
                raise ModelKeyRulesError(
                    f"la regla de respaldo de {rule.category} debe tener "
                    "condición vacía"
                )
        for field, expected in rule.condition.items():
            if field not in CATEGORY_FIELDS[rule.category]:
                raise ModelKeyRulesError(
                    f"campo desconocido en la regla de {rule.category}: "
                    f"{field!r}. Campos válidos: "
                    f"{', '.join(sorted(CATEGORY_FIELDS[rule.category]))}"
                )
            if not _valid_condition_value(expected):
                raise ModelKeyRulesError(
                    f"valor de condición inválido en {rule.category}.{field}: "
                    f"{expected!r}"
                )
    for category, count in fallbacks.items():
        if count > 1:
            raise ModelKeyRulesError(
                f"{category} tiene {count} reglas de respaldo; el esquema "
                "admite una por categoría"
            )
    if require_all_categories:
        missing = sorted(set(CATEGORY_FIELDS) - categories)
        if missing:
            raise ModelKeyRulesError(
                "faltan reglas para: " + ", ".join(missing)
                + ". Siembre las reglas iniciales con --seed-rules."
            )
        for category in sorted(categories):
            category_rules = [r for r in rules if r.category == category]
            if not any(
                rule.is_fallback or not rule.condition
                for rule in category_rules
            ):
                raise ModelKeyRulesError(
                    f"{category} no tiene regla de respaldo ni regla "
                    "incondicional; alguna pieza podría quedar sin modelo"
                )


def _rule_from_mapping(
    item: Mapping[str, Any], *, rule_id: int | None = None
) -> ModelKeyRule:
    category = item.get("category")
    if not isinstance(category, str) or not category:
        raise ModelKeyRulesError("regla sin categoría")
    raw_priority = item.get("priority")
    if isinstance(raw_priority, bool) or not isinstance(raw_priority, int):
        raise ModelKeyRulesError(
            f"prioridad inválida en la regla de {category}: {raw_priority!r}"
        )
    condition = item.get("condition", {})
    if not isinstance(condition, dict):
        raise ModelKeyRulesError(
            f"condición inválida en la regla de {category}: debe ser un objeto"
        )
    model_key = item.get("model_key")
    if not isinstance(model_key, str):
        raise ModelKeyRulesError(f"model_key inválido en la regla de {category}")
    is_fallback = item.get("is_fallback", False)
    if not isinstance(is_fallback, bool):
        raise ModelKeyRulesError(
            f"is_fallback inválido en la regla de {category}: {is_fallback!r}"
        )
    notes = item.get("notes")
    if notes is not None and not isinstance(notes, str):
        raise ModelKeyRulesError(
            f"notes inválido en la regla de {category}: {notes!r}"
        )
    return ModelKeyRule(
        id=rule_id,
        category=category,
        priority=raw_priority,
        condition=condition,
        model_key=model_key.strip(),
        is_fallback=is_fallback,
        notes=notes.strip() if notes and notes.strip() else None,
    )


def load_rule_seed(root: Path = DEFAULT_ROOT) -> tuple[int, tuple[ModelKeyRule, ...]]:
    """Carga y valida ``model_key/reglas.json`` (solo reglas iniciales)."""

    path = Path(root) / RULES_PATH
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("schema") != "1.7":
        raise ModelKeyRulesError(f"{path} no declara schema 1.7")
    raw_rules = payload.get("rules")
    if not isinstance(raw_rules, list) or not raw_rules:
        raise ModelKeyRulesError(f"{path} no contiene reglas")
    rules = tuple(_rule_from_mapping(item) for item in raw_rules)
    _validate_rules(rules, require_all_categories=True)
    version = payload.get("version")
    if isinstance(version, bool) or not isinstance(version, int):
        raise ModelKeyRulesError(f"{path} no declara una versión válida")
    return version, rules


def seed_model_key_rules(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
    *,
    only_if_empty: bool = False,
) -> int:
    """Inserta las reglas iniciales sin sobrescribir las editadas.

    ``ON CONFLICT (category, priority) DO NOTHING`` conserva cualquier cambio
    hecho en PostgreSQL. Con ``only_if_empty`` no toca una tabla ya poblada.
    """

    if only_if_empty:
        with conn.cursor() as cursor:
            cursor.execute("SELECT count(*) FROM model_key_rules")
            if int(cursor.fetchone()[0]) > 0:
                return 0
    _version, rules = load_rule_seed(root)
    inserted = 0
    with conn.cursor() as cursor:
        for rule in rules:
            cursor.execute(
                "INSERT INTO model_key_rules "
                "(category, priority, condition, model_key, is_fallback, notes) "
                "VALUES (%s, %s, %s, %s, %s, %s) "
                "ON CONFLICT (category, priority) DO NOTHING",
                (
                    rule.category,
                    rule.priority,
                    Jsonb(dict(rule.condition)),
                    rule.model_key,
                    rule.is_fallback,
                    rule.notes,
                ),
            )
            inserted += cursor.rowcount
    return inserted


def load_model_key_rules(
    conn: psycopg.Connection,
) -> tuple[ModelKeyRule, ...]:
    """Lee las reglas vigentes de PostgreSQL y las valida."""

    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT id, category, priority, condition, model_key, "
            "is_fallback, notes FROM model_key_rules "
            "ORDER BY category, priority"
        )
        rows = cursor.fetchall()
    rules = tuple(
        _rule_from_mapping(
            {
                "category": row[1],
                "priority": row[2],
                "condition": row[3],
                "model_key": row[4],
                "is_fallback": row[5],
                "notes": row[6],
            },
            rule_id=int(row[0]),
        )
        for row in rows
    )
    _validate_rules(rules, require_all_categories=True)
    return rules


def _rules_by_category(
    rules: Iterable[ModelKeyRule],
) -> dict[str, tuple[ModelKeyRule, ...]]:
    grouped: dict[str, list[ModelKeyRule]] = defaultdict(list)
    for rule in rules:
        grouped[rule.category].append(rule)
    return {
        category: tuple(
            sorted(items, key=lambda rule: (rule.is_fallback, rule.priority))
        )
        for category, items in grouped.items()
    }


def _value_matches(actual: object, expected: object) -> bool:
    if expected is None:
        return actual is None
    if isinstance(expected, bool):
        return actual is expected
    if isinstance(actual, str) and isinstance(expected, str):
        return actual.strip().casefold() == expected.strip().casefold()
    if isinstance(expected, (list, tuple)):
        return any(_value_matches(actual, item) for item in expected)
    return actual == expected


def _matches(condition: Mapping[str, object], values: Mapping[str, object]) -> bool:
    for field, expected in condition.items():
        if field not in values:
            raise ModelKeyRulesError(
                f"la regla usa un campo que la pieza no expone: {field!r}"
            )
        if not _value_matches(values[field], expected):
            return False
    return True


def load_component_values(
    conn: psycopg.Connection,
) -> list[ComponentValues]:
    """Lee las piezas y los campos de su tabla de especificaciones."""

    rows: list[ComponentValues] = []
    for spec in CATEGORY_SPECS:
        columns = ", ".join(f"s.{column}" for column in spec.columns)
        sql = (
            f"SELECT c.id, c.brand, {columns} "
            "FROM components c "
            f"LEFT JOIN {spec.table} s ON s.component_id = c.id "
            "WHERE c.category = %s ORDER BY c.id"
        )
        with conn.cursor() as cursor:
            cursor.execute(sql, (spec.category,))
            for row in cursor.fetchall():
                values: dict[str, object] = {"brand": row[1]}
                values.update(
                    {
                        column: row[index + 2]
                        for index, column in enumerate(spec.columns)
                    }
                )
                rows.append(
                    ComponentValues(
                        component_id=int(row[0]),
                        category=spec.category,
                        values=values,
                    )
                )
    return rows


def assign_components(
    rows: Sequence[ComponentValues],
    rules: Iterable[ModelKeyRule],
) -> tuple[list[ComponentAssignment], list[ComponentValues]]:
    """Aplica las reglas en orden y separa las piezas sin modelo."""

    grouped = _rules_by_category(rules)
    assignments: list[ComponentAssignment] = []
    unassigned: list[ComponentValues] = []
    for row in rows:
        rule = next(
            (
                candidate
                for candidate in grouped.get(row.category, ())
                if _matches(candidate.condition, row.values)
            ),
            None,
        )
        if rule is None:
            unassigned.append(row)
        else:
            assignments.append(ComponentAssignment(component=row, rule=rule))
    return assignments, unassigned


def _database_totals(conn: psycopg.Connection) -> tuple[int, int, int]:
    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT count(*), "
            "count(*) FILTER (WHERE model_key IS NULL), "
            "count(*) FILTER (WHERE model_key IS NOT NULL) "
            "FROM components"
        )
        total, without_model_key, assigned = cursor.fetchone()
    return int(total), int(without_model_key), int(assigned)


def _fallback_breakdown(
    assignments: Sequence[ComponentAssignment],
) -> list[dict[str, Any]]:
    groups: dict[tuple[str, str, str], int] = Counter()
    values_by_key: dict[tuple[str, str, str], dict[str, object]] = {}
    for assignment in assignments:
        if not assignment.rule.is_fallback:
            continue
        category = assignment.component.category
        values = {
            field: assignment.component.values.get(field)
            for field in REPORT_CONTEXT_FIELDS.get(category, ())
        }
        values_key = json.dumps(values, sort_keys=True, ensure_ascii=False)
        key = (category, assignment.model_key, values_key)
        groups[key] += 1
        values_by_key[key] = values
    category_order = {
        spec.category: index for index, spec in enumerate(CATEGORY_SPECS)
    }
    return [
        {
            "category": category,
            "model_key": model_key,
            "values": values_by_key[(category, model_key, values_key)],
            "count": count,
        }
        for (category, model_key, values_key), count in sorted(
            groups.items(),
            key=lambda item: (
                category_order[item[0][0]],
                -item[1],
                item[0][2],
            ),
        )
    ]


def build_report(
    conn: psycopg.Connection,
    rules: Sequence[ModelKeyRule],
    assignments: Sequence[ComponentAssignment],
    rows: Sequence[ComponentValues],
    rule_version: int,
) -> dict[str, Any]:
    """Informe calculado desde la base y las reglas aplicadas."""

    total, without_model_key, assigned = _database_totals(conn)
    if total != len(rows):
        raise RuntimeError(
            "el catálogo cambió durante la asignación; vuelva a ejecutar"
        )
    fallback_total = sum(1 for item in assignments if item.rule.is_fallback)
    if assigned != len(assignments):
        raise RuntimeError(
            "la base no refleja todas las asignaciones calculadas"
        )

    grouped_rules = _rules_by_category(rules)
    assignments_by_category: dict[str, list[ComponentAssignment]] = defaultdict(
        list
    )
    for assignment in assignments:
        assignments_by_category[assignment.component.category].append(assignment)
    rows_by_category: dict[str, list[ComponentValues]] = defaultdict(list)
    for row in rows:
        rows_by_category[row.category].append(row)

    categories: list[dict[str, Any]] = []
    for spec in CATEGORY_SPECS:
        category_assignments = assignments_by_category[spec.category]
        matched_by_rule = Counter(
            assignment.rule.id for assignment in category_assignments
        )
        by_model_key = Counter(
            assignment.model_key for assignment in category_assignments
        )
        category_fallback = sum(
            1 for item in category_assignments if item.rule.is_fallback
        )
        missing_data = {
            field: sum(
                1
                for row in rows_by_category[spec.category]
                if row.values.get(field) is None
            )
            for field in REPORT_CONTEXT_FIELDS.get(spec.category, ())
        }
        categories.append(
            {
                "category": spec.category,
                "label": spec.label,
                "components": len(rows_by_category[spec.category]),
                "assigned": len(category_assignments),
                "fallback": category_fallback,
                "missing_data": missing_data,
                "by_model_key": [
                    {"model_key": model_key, "count": count}
                    for model_key, count in sorted(by_model_key.items())
                ],
                "rules": [
                    {
                        "priority": rule.priority,
                        "model_key": rule.model_key,
                        "is_fallback": rule.is_fallback,
                        "condition": _sort_condition(rule.condition),
                        "matched": matched_by_rule.get(rule.id, 0),
                        "notes": rule.notes,
                    }
                    for rule in grouped_rules.get(spec.category, ())
                ],
            }
        )

    fallback_by_category = {
        item["category"]: item["fallback"] for item in categories
    }
    notes = [
        "Las reglas se leen de model_key_rules y se editan en PostgreSQL sin "
        "tocar código. model_key/reglas.json solo siembra reglas cuando la "
        "tabla está vacía o se pide con --seed-rules.",
        "model_key es solo representación visual: no afirma compatibilidad, "
        "consumo ni FPS. Esos datos salen del catálogo y los calcula el "
        "backend.",
        f"Respaldo: {fallback_total} piezas usaron una regla is_fallback. El "
        "respaldo usa el modelo base/genérico de la categoría; no inventa una "
        "variante ni afirma el dato faltante.",
        f"RAM: {fallback_by_category['memory']} piezas sin iluminación "
        "declarada (memory_specs.lighting NULL) usan ram_norgb; no se afirma "
        "ausencia de RGB.",
        f"Cooler: {fallback_by_category['cooler']} piezas sin tipo/radiador "
        "declarado usan cooler_air; no se afirma que sean de aire.",
        f"GPU: {fallback_by_category['gpu']} piezas sin modelo propio (Intel "
        f"Arc) usan gpu_nvidia. Placas de marca distinta a ASUS/MSI: "
        f"{fallback_by_category['motherboard']} usan mobo_asus. Son "
        "aproximaciones visuales.",
        f"Almacenamiento: {fallback_by_category['storage']} piezas sin "
        "combinación exacta (HDD 3.5\", M.2 SATA, mSATA, U.2, SAS, PCIe, "
        "PATA) usan ssd_sata_25; no hay modelo propio y queda registrado para "
        "futuras versiones.",
        f"CPU: {fallback_by_category['cpu']} en respaldo (no hay CPU de "
        f"fabricante desconocido). Fuente y gabinete: "
        f"{fallback_by_category['psu'] + fallback_by_category['case']} en "
        "respaldo; son siempre genéricos por regla, no por falta de dato.",
        "Piezas sin model_key: 0. Criterio de aceptación verificado contra la "
        "base.",
    ]

    return {
        "schema": "1.7",
        "title": "Asignación de modelo 3D (model_key)",
        "rule_source": {
            "path": RULES_PATH.as_posix(),
            "version": rule_version,
            "rules": len(rules),
        },
        "components": {
            "total": total,
            "assigned": assigned,
            "without_model_key": without_model_key,
            "fallback": fallback_total,
        },
        "categories": categories,
        "fallback_breakdown": _fallback_breakdown(assignments),
        "notes": notes,
    }


def assign_model_keys(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
) -> dict[str, Any]:
    """Asigna ``model_key`` a todas las piezas; no confirma la transacción.

    Si la tabla de reglas está vacía, siembra las reglas iniciales. Si ya hay
    reglas, usa las de la base tal como están (editables).
    """

    seed_model_key_rules(conn, root, only_if_empty=True)
    rule_version, _seed_rules = load_rule_seed(root)
    rules = load_model_key_rules(conn)
    rows = load_component_values(conn)
    if not rows:
        raise ModelKeyRulesError(
            "no hay componentes: cargue el catálogo (spec 1.5) antes de 1.7"
        )
    assignments, unassigned = assign_components(rows, rules)
    if unassigned:
        raise UnassignedModelKeyError(unassigned)
    with conn.cursor() as cursor:
        cursor.executemany(
            "UPDATE components SET model_key = %s WHERE id = %s",
            [
                (assignment.model_key, assignment.component.component_id)
                for assignment in assignments
            ],
        )
    return build_report(conn, rules, assignments, rows, rule_version)


def _write_report(report: Mapping[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Asigna model_key a las piezas desde reglas en PostgreSQL."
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
    parser.add_argument(
        "--seed-rules",
        action="store_true",
        help="Inserta las reglas iniciales que falten sin sobrescribir "
        "las editadas en la base.",
    )
    args = parser.parse_args(argv)
    if not args.database_url:
        parser.error("falta --database-url o la variable DATABASE_URL")

    root = args.root.resolve()
    try:
        with psycopg.connect(args.database_url) as conn:
            inserted = 0
            if args.seed_rules:
                inserted = seed_model_key_rules(conn, root)
            report = assign_model_keys(conn, root)
    except (ModelKeyRulesError, UnassignedModelKeyError) as error:
        print(f"Asignación bloqueada: {error}", file=sys.stderr)
        return 2

    output = args.report or root / REPORT_PATH
    _write_report(report, output)
    components = report["components"]
    print(
        f"model_key asignado: {components['assigned']}/"
        f"{components['total']} piezas, "
        f"{components['fallback']} en respaldo, "
        f"{components['without_model_key']} sin modelo. Informe en {output}"
    )
    if args.seed_rules:
        print(f"Reglas iniciales insertadas: {inserted}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
