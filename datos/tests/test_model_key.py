"""Pruebas de la asignación de model_key (spec 1.7, integración parcial)."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import pytest

from pc_builder_data.carga import CATEGORY_SPECS, load_catalog
from pc_builder_data.model_key import (
    ComponentValues,
    ModelKeyRule,
    ModelKeyRulesError,
    _matches,
    _validate_rules,
    assign_components,
    assign_model_keys,
    load_rule_seed,
)

ROOT = Path(__file__).resolve().parents[1]
REPORT_PATH = ROOT / "informes" / "1.7-asignacion-model-key.json"
ANEXO_KEYS = {
    "mobo_asus",
    "mobo_msi",
    "cpu_amd",
    "cpu_intel",
    "gpu_nvidia",
    "gpu_amd",
    "ram_rgb",
    "ram_norgb",
    "cooler_air",
    "cooler_liquid",
    "psu_generic",
    "case_midtower",
    "ssd_m2_nvme",
    "ssd_sata_25",
}
CATEGORY_IDS = {spec.category for spec in CATEGORY_SPECS}

# (total, asignadas, modelo faltante, dato desconocido, por model_key)
EXPECTED_CATEGORIES = {
    "cpu": (1413, 1413, 0, 0, {"cpu_amd": 455, "cpu_intel": 958}),
    "motherboard": (4973, 2131, 2842, 0, {"mobo_asus": 1229, "mobo_msi": 902}),
    "memory": (13553, 0, 0, 13553, {}),
    "gpu": (6636, 6588, 48, 0, {"gpu_nvidia": 4189, "gpu_amd": 2399}),
    "case": (6626, 6626, 0, 0, {"case_midtower": 6626}),
    "psu": (3438, 3438, 0, 0, {"psu_generic": 3438}),
    "cooler": (2851, 1293, 0, 1558, {"cooler_liquid": 1293}),
    "storage": (
        6461,
        4437,
        2024,
        0,
        {"ssd_m2_nvme": 2010, "ssd_sata_25": 2427},
    ),
}


def rule(**overrides: Any) -> ModelKeyRule:
    values: dict[str, Any] = {
        "category": "gpu",
        "priority": 10,
        "condition": {"chip_manufacturer": ["nvidia"]},
        "model_key": "gpu_nvidia",
    }
    values.update(overrides)
    return ModelKeyRule(**values)


def test_reglas_iniciales_cubren_las_ocho_categorias_sin_respaldo() -> None:
    version, rules = load_rule_seed(ROOT)
    assert version == 2
    assert len(rules) == 14
    assert {item.category for item in rules} == CATEGORY_IDS
    assert {item.model_key for item in rules} == ANEXO_KEYS
    assert not any(item.is_fallback for item in rules)
    for category in ("psu", "case"):
        category_rules = [item for item in rules if item.category == category]
        assert len(category_rules) == 1
        assert category_rules[0].condition == {}


def test_condicion_igualdad_sin_distinguir_mayusculas_y_nulos() -> None:
    assert _matches({"brand": ["ASUS"]}, {"brand": "Asus"})
    assert _matches({"brand": "asus"}, {"brand": " ASUS "})
    assert _matches({"lighting": None}, {"lighting": None})
    assert not _matches({"lighting": None}, {"lighting": True})
    assert _matches({"lighting": False}, {"lighting": False})
    assert _matches({"brand": ["asus", "msi"]}, {"brand": "MSI"})
    assert _matches({}, {})
    with pytest.raises(ModelKeyRulesError, match="campo"):
        _matches({"unknown": "x"}, {"brand": "Asus"})


def test_reglas_invalidas_se_rechazan_antes_de_asignar() -> None:
    with pytest.raises(ModelKeyRulesError, match="categoría desconocida"):
        _validate_rules(
            [rule(category="monitor")], require_all_categories=False
        )
    with pytest.raises(ModelKeyRulesError, match="campo desconocido"):
        _validate_rules(
            [rule(condition={"unknown": "x"})],
            require_all_categories=False,
        )
    with pytest.raises(ModelKeyRulesError, match="respaldo"):
        _validate_rules(
            [rule(is_fallback=True, condition={"brand": ["msi"]})],
            require_all_categories=False,
        )
    with pytest.raises(ModelKeyRulesError, match="prioridad duplicada"):
        _validate_rules(
            [rule(id=1), rule(id=2)],
            require_all_categories=False,
        )
    with pytest.raises(ModelKeyRulesError, match="prioridad inválida"):
        _validate_rules(
            [rule(priority=-1)], require_all_categories=False
        )
    with pytest.raises(ModelKeyRulesError, match="model_key vacío"):
        _validate_rules(
            [rule(model_key="  ")], require_all_categories=False
        )
    with pytest.raises(ModelKeyRulesError, match="faltan reglas"):
        _validate_rules([rule()], require_all_categories=True)


def test_reglas_aplican_prioridad_y_no_usan_respaldo() -> None:
    rules = (
        rule(id=1, priority=10),
        rule(
            id=2,
            priority=20,
            condition={"chip_manufacturer": ["amd"]},
            model_key="gpu_amd",
        ),
        rule(
            id=3,
            priority=1000,
            condition={},
            model_key="gpu_nvidia",
            is_fallback=True,
        ),
    )
    rows = [
        ComponentValues(1, "gpu", {"chip_manufacturer": "nvidia"}),
        ComponentValues(2, "gpu", {"chip_manufacturer": "amd"}),
        ComponentValues(3, "gpu", {"chip_manufacturer": "intel"}),
        ComponentValues(4, "gpu", {"chip_manufacturer": None}),
    ]
    assignments, unassigned = assign_components(rows, rules)
    assert {
        item.component.component_id: item.model_key for item in assignments
    } == {1: "gpu_nvidia", 2: "gpu_amd"}
    assert [item.component_id for item in unassigned] == [3, 4]
    assert not any(item.rule.is_fallback for item in assignments)


def test_pieza_sin_regla_queda_sin_model_key_sin_inventarlo() -> None:
    rules = (rule(id=1, priority=10),)
    rows = [ComponentValues(7, "gpu", {"chip_manufacturer": "intel"})]
    assignments, unassigned = assign_components(rows, rules)
    assert assignments == []
    assert [item.component_id for item in unassigned] == [7]


# --- Pruebas reales contra PostgreSQL -------------------------------------


def database_required() -> bool:
    value = os.environ.get("REQUIRE_TEST_DATABASE", "").strip()
    return bool(value) and value.lower() != "false"


@pytest.fixture(scope="module")
def assigned() -> dict[str, Any]:
    url = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not url:
        if database_required():
            pytest.fail(
                "falta TEST_DATABASE_URL: REQUIRE_TEST_DATABASE exige las "
                "pruebas PostgreSQL de 1.7"
            )
        pytest.skip(
            "sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de 1.7"
        )

    psycopg = pytest.importorskip("psycopg")
    connection = psycopg.connect(url)
    try:
        if connection.info.dbname == "pc_builder":
            pytest.fail(
                "TEST_DATABASE_URL apunta a la base de desarrollo pc_builder; "
                "use una base PostgreSQL de prueba separada"
            )
        with connection.cursor() as cursor:
            cursor.execute(
                "TRUNCATE TABLE data_sources RESTART IDENTITY CASCADE"
            )
            cursor.execute(
                "TRUNCATE TABLE model_key_rules RESTART IDENTITY"
            )
        connection.commit()

        load_catalog(connection, ROOT)
        report = assign_model_keys(connection, ROOT)
        connection.commit()

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT count(*), count(*) FILTER (WHERE is_fallback) "
                "FROM model_key_rules"
            )
            rules_total, rules_fallback = cursor.fetchone()

        yield {
            "connection": connection,
            "report": report,
            "rules_total": rules_total,
            "rules_fallback": rules_fallback,
        }
    finally:
        connection.rollback()
        connection.close()


def test_reglas_quedan_en_postgresql_sin_respaldo(assigned: dict[str, Any]) -> None:
    assert assigned["rules_total"] == 14
    assert assigned["rules_fallback"] == 0


def test_asignacion_parcial_deja_null_los_casos_no_resueltos(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT count(*), count(*) FILTER (WHERE model_key IS NULL) "
            "FROM components"
        )
        total, without_model_key = cursor.fetchone()
    assert total == 45951
    assert without_model_key == 20025
    assert assigned["report"]["components"] == {
        "total": 45951,
        "assigned": 25926,
        "without_model_key": 20025,
    }
    assert assigned["report"]["unassigned"] == {
        "total": 20025,
        "missing_model": 4914,
        "unknown_data": 15111,
    }


def test_conteos_por_categoria(assigned: dict[str, Any]) -> None:
    categories = {
        item["category"]: item for item in assigned["report"]["categories"]
    }
    assert set(categories) == CATEGORY_IDS
    for category, expected in EXPECTED_CATEGORIES.items():
        total, assigned_count, missing, unknown, by_model_key = expected
        item = categories[category]
        assert item["components"] == total, category
        assert item["assigned"] == assigned_count, category
        assert item["without_model_key"] == total - assigned_count, category
        assert item["missing_model"] == missing, category
        assert item["unknown_data"] == unknown, category
        assert {
            entry["model_key"]: entry["count"]
            for entry in item["by_model_key"]
        } == by_model_key, category


def test_inventario_de_modelos_faltantes(assigned: dict[str, Any]) -> None:
    breakdown = assigned["report"]["missing_models"]
    assert sum(item["count"] for item in breakdown) == 4914
    grouped = {
        (
            item["category"],
            json.dumps(item["values"], sort_keys=True),
        ): item["count"]
        for item in breakdown
    }
    assert grouped[("motherboard", '{"brand": "Gigabyte"}')] == 1094
    assert grouped[("motherboard", '{"brand": "ASRock"}')] == 899
    assert grouped[("gpu", '{"chip_manufacturer": "intel"}')] == 48
    assert grouped[("storage", '{"form_factor": "3.5", "interface": "sata"}')] == 1256
    assert grouped[("storage", '{"form_factor": "m2", "interface": "sata"}')] == 248
    assert grouped[("storage", '{"form_factor": "msata", "interface": "msata"}')] == 140
    assert all(item["reason"] for item in breakdown)


def test_inventario_de_datos_desconocidos(assigned: dict[str, Any]) -> None:
    breakdown = assigned["report"]["unknown_data"]
    assert sum(item["count"] for item in breakdown) == 15111
    grouped = {
        (
            item["category"],
            tuple(item["missing_fields"]),
            json.dumps(item["values"], sort_keys=True),
        ): item["count"]
        for item in breakdown
    }
    assert grouped[("memory", ("lighting",), '{"lighting": null}')] == 13553
    assert grouped[("cooler", ("cooler_type",), '{"cooler_type": null}')] == 1558
    categories = {
        item["category"]: item for item in assigned["report"]["categories"]
    }
    assert categories["memory"]["missing_data"]["lighting"] == 13553
    assert categories["cooler"]["missing_data"]["cooler_type"] == 1558


def test_respaldo_guardado_en_la_base_no_se_aplica(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO model_key_rules "
                "(category, priority, condition, model_key, is_fallback, notes) "
                "VALUES ('gpu', 999, '{}'::jsonb, 'gpu_nvidia', true, "
                "'respaldo heredado')"
            )
        report = assign_model_keys(connection, ROOT)
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT count(*) FROM components c "
                "JOIN gpu_specs g ON g.component_id = c.id "
                "WHERE g.chip_manufacturer = 'intel' "
                "AND c.model_key IS NOT NULL"
            )
            assert cursor.fetchone()[0] == 0
        assert report["rules"]["ignored_fallback"] == 1
        assert report["ignored_fallback_rules"] == [
            {
                "category": "gpu",
                "priority": 999,
                "model_key": "gpu_nvidia",
                "notes": "respaldo heredado",
            }
        ]
        assert report["components"]["without_model_key"] == 20025
    finally:
        with connection.cursor() as cursor:
            cursor.execute(
                "DELETE FROM model_key_rules "
                "WHERE category = 'gpu' AND priority = 999"
            )
        assign_model_keys(connection, ROOT)


def test_asignacion_repetida_no_cambia(assigned: dict[str, Any]) -> None:
    second = assign_model_keys(assigned["connection"], ROOT)
    assert second == assigned["report"]


def test_reglas_se_leen_de_la_base_y_se_pueden_editar(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE model_key_rules SET model_key = 'mobo_msi' "
                "WHERE category = 'motherboard' AND priority = 10"
            )
        changed = assign_model_keys(connection, ROOT)
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT count(*) FROM components "
                "WHERE category = 'motherboard' AND brand = 'Asus' "
                "AND model_key = 'mobo_msi'"
            )
            assert cursor.fetchone()[0] == 1229
        motherboard = next(
            item
            for item in changed["categories"]
            if item["category"] == "motherboard"
        )
        assert {
            entry["model_key"]: entry["count"]
            for entry in motherboard["by_model_key"]
        } == {"mobo_msi": 2131}
        assert motherboard["without_model_key"] == 2842
    finally:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE model_key_rules SET model_key = 'mobo_asus' "
                "WHERE category = 'motherboard' AND priority = 10"
            )
        assign_model_keys(connection, ROOT)


def test_reglas_incompletas_bloquean_sin_cambiar_la_base(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]

    class Rollback(Exception):
        pass

    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(
                    "DELETE FROM model_key_rules WHERE category = 'motherboard'"
                )
            with pytest.raises(ModelKeyRulesError, match="motherboard"):
                assign_model_keys(connection, ROOT)
            raise Rollback

    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT count(*) FROM components "
            "WHERE category = 'motherboard' AND model_key IS NOT NULL"
        )
        assert cursor.fetchone()[0] == 2131


def test_informe_versionado_esta_actualizado(assigned: dict[str, Any]) -> None:
    stored = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    assert stored == assigned["report"]
