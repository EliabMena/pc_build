"""Asignación de ``model_key`` desde reglas en PostgreSQL (spec 1.7).

Las reglas viven en la tabla ``model_key_rules`` y se cambian en la base sin
tocar código. ``model_key/reglas.json`` solo siembra reglas cuando la tabla
está vacía (o cuando se pide explícitamente); una edición en PostgreSQL manda.
Al sembrar de forma explícita, las reglas que aún coinciden con una versión
anterior de ``model_key/reglas-versiones.json`` se actualizan a la versión
actual; las reglas editadas o añadidas por el usuario se conservan intactas.
El informe solo declara la versión de reglas que la base contiene de verdad.

La asignación no crea ni altera tablas y no calcula compatibilidad, consumo ni
FPS: solo elige la representación visual. Primero aplica las reglas directas
(por dato); si ninguna coincide, aplica la regla de respaldo ``is_fallback``
de la categoría, que usa el modelo genérico de la categoría (M1–M15). Así
ninguna pieza queda sin representación y el informe cuenta cuántas cayeron en
el respaldo. El respaldo no inventa datos ni afirma compatibilidad: es solo un
modelo visual. Si una categoría no tuviera regla ni respaldo, la asignación se
bloquea en vez de dejar ``model_key`` NULL.

El paquete 3D tiene los modelos del anexo A y los M1–M15 de la spec 1.7.1:
marcas de placa (Gigabyte, ASRock, Intel, EVGA, Zotac, NZXT), HDD 3.5",
SSD M.2 SATA y mSATA, y un genérico por categoría. Solo se aceptan esas
claves; una clave inventada bloquea la asignación.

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
HISTORY_PATH = Path("model_key") / "reglas-versiones.json"
REPORT_PATH = Path("informes") / "1.7-asignacion-model-key.json"
CATEGORY_FIELDS = {
    spec.category: frozenset({"brand", *spec.columns})
    for spec in CATEGORY_SPECS
}
CATEGORY_BY_ID = {spec.category: spec for spec in CATEGORY_SPECS}

# Claves de modelo disponibles para cada categoría: las 14 del anexo A más
# las 15 incorporadas en la spec 1.7.1 (modelos/ M1–M15). Ninguna regla,
# directa o de respaldo, puede asignar una clave ajena a su categoría: el
# visor 3D solo tiene estos modelos. Las claves genéricas (mobo_generic,
# cpu_generic, gpu_generic, ram_generic, cooler_generic, storage_generic) son
# el respaldo de su categoría para datos desconocidos o marcas sin modelo.
CATEGORY_MODEL_KEYS = {
    "motherboard": frozenset(
        {
            "mobo_asus",
            "mobo_msi",
            "mobo_gigabyte",
            "mobo_asrock",
            "mobo_intel",
            "mobo_evga",
            "mobo_zotac",
            "mobo_nzxt",
            "mobo_generic",
        }
    ),
    "cpu": frozenset({"cpu_amd", "cpu_intel", "cpu_generic"}),
    "gpu": frozenset({"gpu_nvidia", "gpu_amd", "gpu_generic"}),
    "memory": frozenset({"ram_rgb", "ram_norgb", "ram_generic"}),
    "cooler": frozenset({"cooler_air", "cooler_liquid", "cooler_generic"}),
    "psu": frozenset({"psu_generic"}),
    "case": frozenset({"case_midtower"}),
    "storage": frozenset(
        {
            "ssd_m2_nvme",
            "ssd_sata_25",
            "hdd_35",
            "ssd_m2_sata",
            "ssd_msata",
            "storage_generic",
        }
    ),
}

# Campos que deciden el modelo de cada categoría. Se usan para agrupar y
# describir las piezas que caen en el respaldo; nunca para inferir un valor.
DECISION_FIELDS = {
    "cpu": ("brand",),
    "motherboard": ("brand",),
    "memory": ("lighting",),
    "gpu": ("chip_manufacturer",),
    "case": (),
    "psu": (),
    "cooler": ("cooler_type",),
    "storage": ("interface", "form_factor"),
}

# Campos cuya ausencia impide decidir el modelo: se informan como dato
# desconocido, no como modelo faltante.
UNKNOWN_DATA_FIELDS = {
    "cpu": (),
    "motherboard": (),
    "memory": ("lighting",),
    "gpu": ("chip_manufacturer",),
    "case": (),
    "psu": (),
    "cooler": ("cooler_type",),
    "storage": ("interface", "form_factor"),
}

MISSING_MODEL_REASON = {
    "cpu": "fabricante sin modelo",
    "motherboard": "marca sin modelo",
    "memory": "iluminación sin modelo",
    "gpu": "chip sin modelo",
    "case": "sin regla aplicable",
    "psu": "sin regla aplicable",
    "cooler": "tipo sin modelo",
    "storage": "combinación sin modelo",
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


@dataclass(frozen=True)
class RuleSeedVersion:
    """Conjunto completo de reglas de una versión anterior del seed."""

    version: int
    rules: tuple[ModelKeyRule, ...]


@dataclass
class SeedResult:
    """Cambios hechos por una siembra de reglas."""

    inserted: int = 0
    updated: int = 0
    removed: int = 0
    preserved: int = 0
    skipped: bool = False


class ModelKeyRulesError(RuntimeError):
    """Reglas ausentes, inválidas o incompletas."""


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

    Un campo de condición desconocido, una clave fuera del anexo A o una
    regla de respaldo con condición se rechazan: una regla mal escrita no
    debe asignar modelos en silencio.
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
        model_key = rule.model_key.strip()
        allowed_keys = CATEGORY_MODEL_KEYS[rule.category]
        if model_key not in allowed_keys:
            raise ModelKeyRulesError(
                f"model_key fuera del anexo para {rule.category}: "
                f"{model_key!r}. Claves permitidas: "
                f"{', '.join(sorted(allowed_keys))}"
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


def load_rule_history(
    root: Path = DEFAULT_ROOT,
) -> tuple[RuleSeedVersion, ...]:
    """Carga las versiones anteriores de reglas, si el archivo existe.

    El historial solo sirve para reconocer reglas sin editar de versiones
    previas y para reportar la versión real de la base. No siembra ni
    reemplaza nada por sí mismo.
    """

    path = Path(root) / HISTORY_PATH
    if not path.exists():
        return ()
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("schema") != "1.7":
        raise ModelKeyRulesError(f"{path} no declara schema 1.7")
    raw_versions = payload.get("versions")
    if raw_versions is None:
        return ()
    if not isinstance(raw_versions, list):
        raise ModelKeyRulesError(f"{path} no declara una lista de versiones")
    seen: set[int] = set()
    snapshots: list[RuleSeedVersion] = []
    for item in raw_versions:
        if not isinstance(item, Mapping):
            raise ModelKeyRulesError(f"{path} contiene una versión inválida")
        version = item.get("version")
        if (
            isinstance(version, bool)
            or not isinstance(version, int)
            or version < 1
        ):
            raise ModelKeyRulesError(
                f"{path} contiene una versión inválida: {version!r}"
            )
        if version in seen:
            raise ModelKeyRulesError(f"{path} repite la versión {version}")
        seen.add(version)
        raw_rules = item.get("rules")
        if not isinstance(raw_rules, list) or not raw_rules:
            raise ModelKeyRulesError(
                f"{path} no contiene reglas para la versión {version}"
            )
        rules = tuple(_rule_from_mapping(rule) for rule in raw_rules)
        _validate_rules(rules, require_all_categories=True)
        snapshots.append(RuleSeedVersion(version=version, rules=rules))
    current_version, _current_rules = load_rule_seed(root)
    if current_version in seen:
        raise ModelKeyRulesError(
            f"{path} repite la versión actual {current_version}"
        )
    return tuple(sorted(snapshots, key=lambda snapshot: snapshot.version))


def _rule_signature(rule: ModelKeyRule) -> tuple[object, ...]:
    """Contenido editable de una regla, sin ``id`` ni orden de campos."""

    return (
        rule.category,
        rule.priority,
        json.dumps(
            _sort_condition(rule.condition), sort_keys=True, ensure_ascii=False
        ),
        rule.model_key,
        rule.is_fallback,
        rule.notes,
    )


def detect_rule_version(
    rules: Sequence[ModelKeyRule],
    root: Path = DEFAULT_ROOT,
) -> int | None:
    """Versión real de un conjunto de reglas, o ``None`` si fue editado.

    Solo devuelve una versión cuando el contenido coincide exactamente con
    la versión actual o con una anterior. Una regla editada, añadida o
    eliminada hace que la versión deje de ser verificable: el informe no
    debe atribuir una versión que la base no contiene.
    """

    current_version, current_rules = load_rule_seed(root)
    snapshots = [
        RuleSeedVersion(version=current_version, rules=current_rules),
        *load_rule_history(root),
    ]
    signature = sorted(_rule_signature(rule) for rule in rules)
    for snapshot in snapshots:
        if signature == sorted(
            _rule_signature(rule) for rule in snapshot.rules
        ):
            return snapshot.version
    return None


def _legacy_signatures(
    history: Sequence[RuleSeedVersion],
) -> dict[tuple[str, int], set[tuple[object, ...]]]:
    legacy: dict[tuple[str, int], set[tuple[object, ...]]] = defaultdict(set)
    for snapshot in history:
        for rule in snapshot.rules:
            legacy[(rule.category, rule.priority)].add(
                _rule_signature(rule)
            )
    return legacy


def seed_model_key_rules(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
    *,
    only_if_empty: bool = False,
) -> SeedResult:
    """Inserta o actualiza las reglas iniciales sin sobrescribir ediciones.

    Con ``only_if_empty`` no toca una tabla ya poblada. Al sembrar de forma
    explícita, una regla que todavía coincide con una versión anterior del
    historial se actualiza a la versión actual, una regla editada o añadida
    por el usuario se conserva, y una regla antigua ya retirada se elimina.
    """

    if only_if_empty:
        with conn.cursor() as cursor:
            cursor.execute("SELECT count(*) FROM model_key_rules")
            if int(cursor.fetchone()[0]) > 0:
                return SeedResult(skipped=True)
    _version, rules = load_rule_seed(root)
    legacy = _legacy_signatures(load_rule_history(root))
    current = {(rule.category, rule.priority): rule for rule in rules}
    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT id, category, priority, condition, model_key, "
            "is_fallback, notes FROM model_key_rules"
        )
        existing = cursor.fetchall()

    existing_rules = [
        ModelKeyRule(
            id=int(row[0]), category=row[1], priority=int(row[2]),
            condition=row[3], model_key=row[4], is_fallback=bool(row[5]),
            notes=row[6],
        )
        for row in existing
    ]
    existing_by_key = {(rule.category, rule.priority): rule for rule in existing_rules}
    customized = [
        rule for rule in existing_rules
        if _rule_signature(rule) not in legacy.get((rule.category, rule.priority), ())
        and ((rule.category, rule.priority) not in current
             or _rule_signature(rule) != _rule_signature(current[(rule.category, rule.priority)]))
    ]
    for key, candidate in current.items():
        prior = existing_by_key.get(key)
        if candidate.is_fallback or (prior is not None and (
            _rule_signature(prior) == _rule_signature(candidate)
            or _rule_signature(prior) not in legacy.get(key, ())
        )):
            continue
        for custom in customized:
            if (custom.is_fallback or custom.category != candidate.category
                    or candidate.priority >= custom.priority
                    or candidate.model_key == custom.model_key):
                continue
            shared = candidate.condition.keys() & custom.condition.keys()
            if all(
                any(_value_matches(left, right) for left in (
                    candidate.condition[field] if isinstance(candidate.condition[field], list)
                    else [candidate.condition[field]]
                ) for right in (
                    custom.condition[field] if isinstance(custom.condition[field], list)
                    else [custom.condition[field]]
                ))
                for field in shared
            ):
                raise ModelKeyRulesError(
                    f"conflicto de precedencia en {candidate.category}: "
                    f"regla {candidate.priority} y personalizada {custom.priority}"
                )

    result = SeedResult()
    existing_keys = {(row[1], int(row[2])) for row in existing}
    with conn.cursor() as cursor:
        for row in existing:
            rule = ModelKeyRule(
                id=int(row[0]),
                category=row[1],
                priority=int(row[2]),
                condition=row[3],
                model_key=row[4],
                is_fallback=bool(row[5]),
                notes=row[6],
            )
            key = (rule.category, rule.priority)
            signature = _rule_signature(rule)
            replacement = current.get(key)
            if replacement is not None:
                if signature == _rule_signature(replacement):
                    continue
                if signature in legacy.get(key, ()):
                    cursor.execute(
                        "UPDATE model_key_rules SET condition = %s, "
                        "model_key = %s, is_fallback = %s, notes = %s "
                        "WHERE id = %s",
                        (
                            Jsonb(dict(replacement.condition)),
                            replacement.model_key,
                            replacement.is_fallback,
                            replacement.notes,
                            rule.id,
                        ),
                    )
                    result.updated += 1
                else:
                    result.preserved += 1
                continue
            if signature in legacy.get(key, ()):
                cursor.execute(
                    "DELETE FROM model_key_rules WHERE id = %s",
                    (rule.id,),
                )
                result.removed += 1
            else:
                result.preserved += 1
        for key, rule in current.items():
            if key in existing_keys:
                continue
            cursor.execute(
                "INSERT INTO model_key_rules "
                "(category, priority, condition, model_key, is_fallback, notes) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (
                    rule.category,
                    rule.priority,
                    Jsonb(dict(rule.condition)),
                    rule.model_key,
                    rule.is_fallback,
                    rule.notes,
                ),
            )
            result.inserted += 1
    return result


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
    """Aplica directas primero y respaldo al final; separa lo no cubierto.

    ``_rules_by_category`` ordena las reglas directas por prioridad y deja las
    de respaldo al final, así el respaldo solo decide cuando ninguna regla por
    dato coincide. Si una pieza queda sin regla ni respaldo, se devuelve en
    ``unassigned`` para que la asignación se bloquee.
    """

    rule_list = tuple(rules)
    # Ninguna regla inválida debe llegar a escribir claves: se valida aquí
    # además de al sembrar y al leer la base.
    _validate_rules(rule_list, require_all_categories=False)
    grouped = _rules_by_category(rule_list)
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


def _decision_values(row: ComponentValues) -> dict[str, object]:
    return {
        field: row.values.get(field)
        for field in DECISION_FIELDS.get(row.category, ())
    }


def _unknown_fields(row: ComponentValues) -> tuple[str, ...]:
    return tuple(
        field
        for field in UNKNOWN_DATA_FIELDS.get(row.category, ())
        if row.values.get(field) is None
    )


def _fallback_reason(row: ComponentValues) -> str:
    """Motivo por el que una pieza dependió del respaldo."""

    unknown = _unknown_fields(row)
    if unknown:
        return "faltan datos: " + ", ".join(unknown)
    return MISSING_MODEL_REASON[row.category]


def _fallback_cases(
    assignments: Sequence[ComponentAssignment],
) -> list[dict[str, Any]]:
    """Agrupa las piezas que cayeron en el respaldo y por qué."""

    category_order = {
        spec.category: index for index, spec in enumerate(CATEGORY_SPECS)
    }
    groups: Counter[tuple[str, str, str, str]] = Counter()
    values_by_key: dict[tuple[str, str, str, str], dict[str, object]] = {}
    for assignment in assignments:
        if not assignment.rule.is_fallback:
            continue
        row = assignment.component
        reason = _fallback_reason(row)
        values = _decision_values(row)
        values_key = json.dumps(values, sort_keys=True, ensure_ascii=False)
        key = (row.category, assignment.model_key, reason, values_key)
        groups[key] += 1
        values_by_key[key] = values
    return [
        {
            "category": category,
            "model_key": model_key,
            "reason": reason,
            "values": values_by_key[(category, model_key, reason, values_key)],
            "count": count,
        }
        for (category, model_key, reason, values_key), count in sorted(
            groups.items(),
            key=lambda item: (
                category_order[item[0][0]],
                -item[1],
                item[0][1],
                item[0][2],
                item[0][3],
            ),
        )
    ]


def build_report(
    conn: psycopg.Connection,
    rules: Sequence[ModelKeyRule],
    assignments: Sequence[ComponentAssignment],
    rows: Sequence[ComponentValues],
    rule_version: int | None,
    seed_version: int,
) -> dict[str, Any]:
    """Informe calculado desde la base y las reglas aplicadas."""

    total, without_model_key, assigned = _database_totals(conn)
    if total != len(rows):
        raise RuntimeError(
            "el catálogo cambió durante la asignación; vuelva a ejecutar"
        )
    if assigned != len(assignments):
        raise RuntimeError(
            "la base no refleja todas las asignaciones calculadas"
        )
    if without_model_key != 0:
        raise RuntimeError(
            f"quedaron {without_model_key} piezas sin model_key: ninguna "
            "pieza puede quedar sin representación"
        )

    fallback_cases = _fallback_cases(assignments)
    fallback_total = sum(item["count"] for item in fallback_cases)
    direct_total = len(assignments) - fallback_total
    if fallback_total != sum(
        1 for assignment in assignments if assignment.rule.is_fallback
    ):
        raise RuntimeError("el inventario de respaldo no cuadra con la base")
    fallback_by_category: Counter[str] = Counter()
    for item in fallback_cases:
        fallback_by_category[item["category"]] += item["count"]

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
        fallback_count = sum(
            1 for assignment in category_assignments if assignment.rule.is_fallback
        )
        missing_data = {
            field: sum(
                1
                for row in rows_by_category[spec.category]
                if row.values.get(field) is None
            )
            for field in UNKNOWN_DATA_FIELDS.get(spec.category, ())
        }
        categories.append(
            {
                "category": spec.category,
                "label": spec.label,
                "components": len(rows_by_category[spec.category]),
                "assigned": len(category_assignments),
                "direct": len(category_assignments) - fallback_count,
                "fallback": fallback_count,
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

    fallback_rules = {
        rule.category: rule.model_key
        for rule in rules
        if rule.is_fallback
    }
    fallback_by_category_report = [
        {
            "category": spec.category,
            "label": spec.label,
            "count": fallback_by_category[spec.category],
            "model_key": fallback_rules.get(spec.category),
        }
        for spec in CATEGORY_SPECS
    ]
    notes = [
        "Las reglas se leen de model_key_rules y se editan en PostgreSQL sin "
        "tocar código. model_key/reglas.json solo siembra reglas cuando la "
        "tabla está vacía o se pide con --seed-rules; al sembrar, las reglas "
        "sin editar de una versión anterior se actualizan y las ediciones del "
        "usuario se conservan.",
        "model_key es solo representación visual: no afirma compatibilidad, "
        "consumo ni FPS. Esos datos salen del catálogo y los calcula el "
        "backend.",
        "Se aplican primero las reglas directas y, si ninguna coincide, la "
        "regla de respaldo is_fallback de la categoría: el 100 % de las "
        "piezas queda con model_key y el respaldo se cuenta aquí.",
        "Solo se aceptan las claves del paquete de modelos: anexo A y "
        "M1–M15. Una regla con otra clave bloquea la asignación sin "
        "escribir nada.",
        f"Respaldo: {fallback_total} piezas. Placas "
        f"{fallback_by_category['motherboard']}, CPU "
        f"{fallback_by_category['cpu']}, GPU {fallback_by_category['gpu']}, "
        f"RAM {fallback_by_category['memory']}, cooler "
        f"{fallback_by_category['cooler']} y almacenamiento "
        f"{fallback_by_category['storage']}. Fuente y gabinete son genéricos "
        "por regla, no por respaldo.",
        "El respaldo usa el modelo genérico de la categoría para datos "
        "desconocidos o marcas sin modelo: no inventa datos ni afirma "
        "compatibilidad, consumo o FPS. El HDD 3.5\" es la representación "
        "visual disponible para 3.5\" SATA; el catálogo no distingue HDD de "
        "SSD en ese formato.",
        "No se inventa ningún dato ni modelo: todos los conteos salen de la "
        "base y de las reglas aplicadas.",
    ]

    return {
        "schema": "1.7",
        "title": "Asignación de modelo 3D (model_key)",
        "rule_source": {
            "path": RULES_PATH.as_posix(),
            "version": rule_version,
            "seed_version": seed_version,
            "matches_seed": rule_version == seed_version,
            "rules": len(rules),
        },
        "rules": {
            "total": len(rules),
            "direct": sum(1 for rule in rules if not rule.is_fallback),
            "fallback": sum(1 for rule in rules if rule.is_fallback),
        },
        "components": {
            "total": total,
            "assigned": assigned,
            "direct": direct_total,
            "fallback": fallback_total,
            "without_model_key": without_model_key,
        },
        "fallback": {
            "total": fallback_total,
            "by_category": fallback_by_category_report,
            "cases": fallback_cases,
        },
        "categories": categories,
        "notes": notes,
    }


def assign_model_keys(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
) -> dict[str, Any]:
    """Asigna ``model_key`` a todas las piezas; no confirma la transacción.

    Si la tabla de reglas está vacía, siembra las reglas iniciales. Si ya hay
    reglas, usa las de la base tal como están (editables). Aplica directas y
    luego el respaldo de la categoría; si una pieza queda sin cobertura, la
    asignación se bloquea. Una ejecución previa no deja claves obsoletas.
    """

    seed_model_key_rules(conn, root, only_if_empty=True)
    seed_version, _seed_rules = load_rule_seed(root)
    rules = load_model_key_rules(conn)
    rule_version = detect_rule_version(rules, root)
    rows = load_component_values(conn)
    if not rows:
        raise ModelKeyRulesError(
            "no hay componentes: cargue el catálogo (spec 1.5) antes de 1.7"
        )
    assignments, unassigned = assign_components(rows, rules)
    if unassigned:
        by_category = Counter(row.category for row in unassigned)
        detail = ", ".join(
            f"{category} ({count})" for category, count in sorted(by_category.items())
        )
        raise ModelKeyRulesError(
            f"hay piezas sin regla ni respaldo: {detail}. Agregue una regla "
            "de respaldo (is_fallback) por categoría en model_key_rules."
        )
    with conn.cursor() as cursor:
        cursor.executemany(
            "UPDATE components SET model_key = %s WHERE id = %s",
            [
                (assignment.model_key, assignment.component.component_id)
                for assignment in assignments
            ],
        )
    return build_report(
        conn, rules, assignments, rows, rule_version, seed_version
    )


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
            seed_result = None
            if args.seed_rules:
                seed_result = seed_model_key_rules(conn, root)
            report = assign_model_keys(conn, root)
    except ModelKeyRulesError as error:
        print(f"Asignación bloqueada: {error}", file=sys.stderr)
        return 2

    output = args.report or root / REPORT_PATH
    _write_report(report, output)
    components = report["components"]
    fallback = report["fallback"]["total"]
    print(
        f"model_key asignado: {components['assigned']}/"
        f"{components['total']} piezas, {fallback} por respaldo, "
        f"{components['without_model_key']} sin modelo. "
        f"Informe en {output}"
    )
    if seed_result is not None:
        print(
            "Reglas: "
            f"{seed_result.inserted} insertadas, "
            f"{seed_result.updated} actualizadas, "
            f"{seed_result.removed} retiradas, "
            f"{seed_result.preserved} editadas por el usuario conservadas."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
