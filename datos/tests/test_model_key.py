"""Pruebas de la asignación de model_key (spec 1.7)."""

from __future__ import annotations

import json
import os
import re
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from pc_builder_data.carga import CATEGORY_SPECS, load_catalog
from pc_builder_data.model_key import (
    CATEGORY_MODEL_KEYS,
    ComponentValues,
    ModelKeyRule,
    ModelKeyRulesError,
    _matches,
    _validate_rules,
    assign_components,
    assign_model_keys,
    detect_rule_version,
    load_model_key_rules,
    load_rule_history,
    load_rule_seed,
    seed_model_key_rules,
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
# Modelos incorporados en la spec 1.7.1 (modelos/ M1–M15).
M171_KEYS = {
    "mobo_generic",
    "cpu_generic",
    "gpu_generic",
    "ram_generic",
    "cooler_generic",
    "storage_generic",
    "mobo_gigabyte",
    "mobo_asrock",
    "mobo_intel",
    "mobo_evga",
    "mobo_zotac",
    "mobo_nzxt",
    "hdd_35",
    "ssd_m2_sata",
    "ssd_msata",
}
ALL_KEYS = ANEXO_KEYS | M171_KEYS
CATEGORY_IDS = {spec.category for spec in CATEGORY_SPECS}
FALLBACK_CATEGORIES = {
    "motherboard",
    "cpu",
    "gpu",
    "memory",
    "cooler",
    "storage",
}

# (total, directas, respaldo, por model_key)
EXPECTED_CATEGORIES = {
    "cpu": (1413, 1413, 0, {"cpu_amd": 455, "cpu_intel": 958}),
    "motherboard": (
        4973,
        4356,
        617,
        {
            "mobo_asus": 1229,
            "mobo_msi": 902,
            "mobo_gigabyte": 1094,
            "mobo_asrock": 899,
            "mobo_intel": 91,
            "mobo_evga": 82,
            "mobo_zotac": 37,
            "mobo_nzxt": 22,
            "mobo_generic": 617,
        },
    ),
    "memory": (13553, 0, 13553, {"ram_generic": 13553}),
    "gpu": (
        6636,
        6588,
        48,
        {"gpu_nvidia": 4189, "gpu_amd": 2399, "gpu_generic": 48},
    ),
    "case": (6626, 6626, 0, {"case_midtower": 6626}),
    "psu": (3438, 3438, 0, {"psu_generic": 3438}),
    "cooler": (
        2851,
        1293,
        1558,
        {"cooler_liquid": 1293, "cooler_generic": 1558},
    ),
    "storage": (
        6461,
        6081,
        380,
        {
            "ssd_m2_nvme": 2010,
            "ssd_sata_25": 2427,
            "hdd_35": 1256,
            "ssd_m2_sata": 248,
            "ssd_msata": 140,
            "storage_generic": 380,
        },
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


def test_reglas_iniciales_cubren_las_ocho_categorias_con_respaldo() -> None:
    version, rules = load_rule_seed(ROOT)
    assert version == 4
    assert len(rules) == 29
    assert {item.category for item in rules} == CATEGORY_IDS
    assert {item.model_key for item in rules} == ALL_KEYS
    fallbacks = [item for item in rules if item.is_fallback]
    assert {item.category for item in fallbacks} == FALLBACK_CATEGORIES
    assert all(item.condition == {} for item in fallbacks)
    for category in ("psu", "case"):
        category_rules = [item for item in rules if item.category == category]
        assert len(category_rules) == 1
        assert not category_rules[0].is_fallback
        assert category_rules[0].condition == {}


def test_historial_conserva_las_versiones_anteriores() -> None:
    current_version, _current_rules = load_rule_seed(ROOT)
    history = load_rule_history(ROOT)
    versions = {snapshot.version for snapshot in history}
    assert 3 in versions
    assert max(versions) < current_version
    previous = next(item for item in history if item.version == 3)
    assert len(previous.rules) == 20
    assert {item.model_key for item in previous.rules} <= ALL_KEYS
    assert {item.category for item in previous.rules} == CATEGORY_IDS


def test_version_real_distingue_actual_anterior_y_editada() -> None:
    current_version, current_rules = load_rule_seed(ROOT)
    assert detect_rule_version(current_rules, ROOT) == current_version
    previous = next(item for item in load_rule_history(ROOT) if item.version == 3)
    assert detect_rule_version(previous.rules, ROOT) == 3
    edited = list(current_rules)
    edited[0] = replace(
        edited[0],
        model_key=(
            "mobo_msi" if edited[0].model_key != "mobo_msi" else "mobo_asus"
        ),
    )
    # Una edición no se disfraza de versión 4: la versión deja de ser cierta.
    assert detect_rule_version(edited, ROOT) is None


def test_condicion_igualdad_sin_distinguir_mayusculas_y_nulos() -> None:
    assert _matches({"brand": ["ASUS"]}, {"brand": "Asus"})
    assert _matches({"brand": "asus"}, {"brand": " ASUS "})
    assert _matches({"lighting": None}, {"lighting": None})
    assert not _matches({"lighting": None}, {"lighting": True})
    assert _matches({"lighting": False}, {"lighting": False})
    # Ausencia conocida (False) no es dato desconocido (None) ni al revés.
    assert not _matches({"lighting": False}, {"lighting": None})
    assert not _matches({"lighting": True}, {"lighting": None})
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
    with pytest.raises(ModelKeyRulesError, match="2 reglas de respaldo"):
        _validate_rules(
            [
                rule(id=1, is_fallback=True, condition={}),
                rule(id=2, is_fallback=True, priority=20, condition={}),
            ],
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


def test_claves_fuera_del_anexo_se_rechazan() -> None:
    cases = (
        ({"category": "gpu"}, "gpu_intel"),
        ({"category": "cpu", "condition": {"brand": ["amd"]}}, "gpu_amd"),
        (
            {"category": "memory", "condition": {"lighting": True}},
            "ram_led",
        ),
        (
            {"category": "storage", "condition": {"interface": ["sata"]}},
            "ssd_m2",
        ),
    )
    for overrides, model_key in cases:
        with pytest.raises(ModelKeyRulesError, match="fuera del anexo"):
            _validate_rules(
                [rule(model_key=model_key, **overrides)],
                require_all_categories=False,
            )
    # El respaldo también queda sujeto al anexo de su categoría.
    with pytest.raises(ModelKeyRulesError, match="gpu_intel"):
        _validate_rules(
            [
                rule(
                    is_fallback=True,
                    condition={},
                    model_key="gpu_intel",
                )
            ],
            require_all_categories=False,
        )


def test_claves_genericas_y_especificas_del_paquete_se_aceptan() -> None:
    cases = (
        ("motherboard", "mobo_gigabyte"),
        ("motherboard", "mobo_generic"),
        ("cpu", "cpu_generic"),
        ("gpu", "gpu_generic"),
        ("memory", "ram_generic"),
        ("cooler", "cooler_generic"),
        ("storage", "hdd_35"),
        ("storage", "ssd_m2_sata"),
        ("storage", "ssd_msata"),
        ("storage", "storage_generic"),
    )
    for category, model_key in cases:
        _validate_rules(
            [
                rule(
                    category=category,
                    condition={},
                    model_key=model_key,
                    is_fallback=model_key.endswith("_generic"),
                )
            ],
            require_all_categories=False,
        )


def test_claves_permitidas_corresponden_a_modelos_disponibles() -> None:
    modelos = ROOT.parent / "modelos"
    pattern = re.compile(r"model_key:\s*['\"]([^'\"]+)['\"]")
    found: set[str] = set()
    for path in modelos.rglob("*.js"):
        if "node_modules" in path.parts:
            continue
        found.update(pattern.findall(path.read_text(encoding="utf-8")))
    # models.js construye `mobo_${brand}` y ram.js elige con un ternario;
    # el anexo A fija esas cuatro variantes.
    found.update({"mobo_asus", "mobo_msi", "ram_rgb", "ram_norgb"})
    allowed = set().union(*CATEGORY_MODEL_KEYS.values())
    assert allowed == ALL_KEYS
    assert allowed <= found, f"claves sin modelo en el paquete: {allowed - found}"
    assert M171_KEYS <= found


def test_modelos_m1_m15_cubren_marcas_variantes_y_genericos() -> None:
    rules = (
        rule(
            id=1,
            category="motherboard",
            priority=10,
            condition={"brand": ["gigabyte"]},
            model_key="mobo_gigabyte",
        ),
        rule(
            id=2,
            category="motherboard",
            priority=20,
            condition={"brand": ["asrock"]},
            model_key="mobo_asrock",
        ),
        rule(
            id=3,
            category="motherboard",
            priority=900,
            condition={},
            model_key="mobo_generic",
            is_fallback=True,
        ),
        rule(
            id=4,
            category="gpu",
            priority=10,
            condition={"chip_manufacturer": ["nvidia"]},
            model_key="gpu_nvidia",
        ),
        rule(
            id=5,
            category="gpu",
            priority=900,
            condition={},
            model_key="gpu_generic",
            is_fallback=True,
        ),
        rule(
            id=6,
            category="storage",
            priority=10,
            condition={"interface": ["sata"], "form_factor": ["3.5"]},
            model_key="hdd_35",
        ),
        rule(
            id=7,
            category="storage",
            priority=20,
            condition={"interface": ["sata"], "form_factor": ["m2"]},
            model_key="ssd_m2_sata",
        ),
        rule(
            id=8,
            category="storage",
            priority=30,
            condition={"interface": ["msata"], "form_factor": ["msata"]},
            model_key="ssd_msata",
        ),
        rule(
            id=9,
            category="storage",
            priority=900,
            condition={},
            model_key="storage_generic",
            is_fallback=True,
        ),
    )
    rows = [
        ComponentValues(1, "motherboard", {"brand": "Gigabyte"}),
        ComponentValues(2, "motherboard", {"brand": "Biostar"}),
        ComponentValues(3, "gpu", {"chip_manufacturer": "nvidia"}),
        ComponentValues(4, "gpu", {"chip_manufacturer": "intel"}),
        ComponentValues(
            5, "storage", {"interface": "sata", "form_factor": "3.5"}
        ),
        ComponentValues(
            6, "storage", {"interface": "sata", "form_factor": "m2"}
        ),
        ComponentValues(
            7, "storage", {"interface": "msata", "form_factor": "msata"}
        ),
        ComponentValues(
            8, "storage", {"interface": "sas", "form_factor": "2.5"}
        ),
    ]
    assignments, unassigned = assign_components(rows, rules)
    assert unassigned == []
    assert {
        assignment.component.component_id: assignment.model_key
        for assignment in assignments
    } == {
        1: "mobo_gigabyte",
        2: "mobo_generic",
        3: "gpu_nvidia",
        4: "gpu_generic",
        5: "hdd_35",
        6: "ssd_m2_sata",
        7: "ssd_msata",
        8: "storage_generic",
    }
    assert [
        assignment.component.component_id
        for assignment in assignments
        if assignment.rule.is_fallback
    ] == [2, 4, 8]


def test_datos_desconocidos_usan_generico_de_su_categoria() -> None:
    rules = (
        rule(
            id=1,
            category="memory",
            priority=10,
            condition={"lighting": True},
            model_key="ram_rgb",
        ),
        rule(
            id=2,
            category="memory",
            priority=900,
            condition={},
            model_key="ram_generic",
            is_fallback=True,
        ),
        rule(
            id=3,
            category="cooler",
            priority=10,
            condition={"cooler_type": ["liquid"]},
            model_key="cooler_liquid",
        ),
        rule(
            id=4,
            category="cooler",
            priority=900,
            condition={},
            model_key="cooler_generic",
            is_fallback=True,
        ),
        rule(
            id=5,
            category="cpu",
            priority=10,
            condition={"brand": ["amd"]},
            model_key="cpu_amd",
        ),
        rule(
            id=6,
            category="cpu",
            priority=900,
            condition={},
            model_key="cpu_generic",
            is_fallback=True,
        ),
    )
    rows = [
        ComponentValues(1, "memory", {"lighting": True}),
        ComponentValues(2, "memory", {"lighting": None}),
        ComponentValues(3, "cooler", {"cooler_type": "liquid"}),
        ComponentValues(4, "cooler", {"cooler_type": None}),
        ComponentValues(5, "cpu", {"brand": "AMD"}),
        ComponentValues(6, "cpu", {"brand": "Other"}),
    ]
    assignments, unassigned = assign_components(rows, rules)
    assert unassigned == []
    assert {
        assignment.component.component_id: assignment.model_key
        for assignment in assignments
    } == {
        1: "ram_rgb",
        2: "ram_generic",
        3: "cooler_liquid",
        4: "cooler_generic",
        5: "cpu_amd",
        6: "cpu_generic",
    }
    assert [
        assignment.component.component_id
        for assignment in assignments
        if assignment.rule.is_fallback
    ] == [2, 4, 6]


def test_ausencia_de_lighting_conocida_es_explicita() -> None:
    rules = (
        rule(
            id=1,
            category="memory",
            priority=10,
            condition={"lighting": True},
            model_key="ram_rgb",
        ),
        rule(
            id=2,
            category="memory",
            priority=20,
            condition={"lighting": False},
            model_key="ram_norgb",
        ),
        rule(
            id=3,
            category="memory",
            priority=900,
            condition={},
            model_key="ram_generic",
            is_fallback=True,
        ),
    )
    rows = [
        ComponentValues(1, "memory", {"lighting": True}),
        ComponentValues(2, "memory", {"lighting": False}),
        ComponentValues(3, "memory", {"lighting": None}),
    ]
    assignments, unassigned = assign_components(rows, rules)
    assert unassigned == []
    by_id = {
        assignment.component.component_id: assignment
        for assignment in assignments
    }
    assert by_id[1].model_key == "ram_rgb"
    assert not by_id[1].rule.is_fallback
    assert by_id[2].model_key == "ram_norgb"
    assert not by_id[2].rule.is_fallback
    # La ausencia no declarada usa el genérico y no se interpreta como False.
    assert by_id[3].model_key == "ram_generic"
    assert by_id[3].rule.is_fallback


def test_reglas_aplican_directas_y_luego_respaldo() -> None:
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
            priority=900,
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
    } == {
        1: "gpu_nvidia",
        2: "gpu_amd",
        3: "gpu_nvidia",
        4: "gpu_nvidia",
    }
    assert unassigned == []
    assert [
        item.component.component_id
        for item in assignments
        if item.rule.is_fallback
    ] == [3, 4]


def test_pieza_sin_regla_ni_respaldo_queda_sin_asignar() -> None:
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


def test_reglas_quedan_en_postgresql_con_respaldo(
    assigned: dict[str, Any],
) -> None:
    assert assigned["rules_total"] == 29
    assert assigned["rules_fallback"] == 6


def test_todas_las_piezas_tienen_model_key(assigned: dict[str, Any]) -> None:
    connection = assigned["connection"]
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT count(*), count(*) FILTER (WHERE model_key IS NULL) "
            "FROM components"
        )
        total, without_model_key = cursor.fetchone()
    assert total == 45951
    assert without_model_key == 0
    assert assigned["report"]["components"] == {
        "total": 45951,
        "assigned": 45951,
        "direct": 29795,
        "fallback": 16156,
        "without_model_key": 0,
    }


def test_conteos_por_categoria(assigned: dict[str, Any]) -> None:
    categories = {
        item["category"]: item for item in assigned["report"]["categories"]
    }
    assert set(categories) == CATEGORY_IDS
    for category, expected in EXPECTED_CATEGORIES.items():
        total, direct, fallback, by_model_key = expected
        item = categories[category]
        assert item["components"] == total, category
        assert item["assigned"] == total, category
        assert item["direct"] == direct, category
        assert item["fallback"] == fallback, category
        assert {
            entry["model_key"]: entry["count"]
            for entry in item["by_model_key"]
        } == by_model_key, category


def test_inventario_de_respaldo(assigned: dict[str, Any]) -> None:
    fallback = assigned["report"]["fallback"]
    assert fallback["total"] == 16156
    by_category = {
        item["category"]: (item["count"], item["model_key"])
        for item in fallback["by_category"]
    }
    assert by_category["motherboard"] == (617, "mobo_generic")
    assert by_category["cpu"] == (0, "cpu_generic")
    assert by_category["gpu"] == (48, "gpu_generic")
    assert by_category["memory"] == (13553, "ram_generic")
    assert by_category["case"] == (0, None)
    assert by_category["psu"] == (0, None)
    assert by_category["cooler"] == (1558, "cooler_generic")
    assert by_category["storage"] == (380, "storage_generic")

    grouped = {
        (
            item["category"],
            item["model_key"],
            json.dumps(item["values"], sort_keys=True),
        ): item["count"]
        for item in fallback["cases"]
    }
    # Las marcas con modelo propio ya no caen al respaldo.
    assert (
        "motherboard",
        "mobo_generic",
        '{"brand": "Gigabyte"}',
    ) not in grouped
    assert (
        "motherboard",
        "mobo_generic",
        '{"brand": "ASRock"}',
    ) not in grouped
    assert grouped[("motherboard", "mobo_generic", '{"brand": "Biostar"}')] == 299
    assert grouped[("motherboard", "mobo_generic", '{"brand": "ECS"}')] == 116
    assert grouped[("gpu", "gpu_generic", '{"chip_manufacturer": "intel"}')] == 48
    assert grouped[("memory", "ram_generic", '{"lighting": null}')] == 13553
    assert grouped[("cooler", "cooler_generic", '{"cooler_type": null}')] == 1558
    # El 3.5" SATA tiene modelo propio (hdd_35); el respaldo queda para
    # combinaciones sin modelo (SAS, PCIe, U.2, PATA).
    assert (
        "storage",
        "storage_generic",
        '{"form_factor": "3.5", "interface": "sata"}',
    ) not in grouped
    assert (
        grouped[
            (
                "storage",
                "storage_generic",
                '{"form_factor": "3.5", "interface": "sas"}',
            )
        ]
        == 137
    )
    assert (
        grouped[
            (
                "storage",
                "storage_generic",
                '{"form_factor": "pcie", "interface": "pcie"}',
            )
        ]
        == 114
    )
    assert sum(item["count"] for item in fallback["cases"]) == 16156
    assert all(item["reason"] for item in fallback["cases"])


def test_respaldo_guardado_en_la_base_se_aplica(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE model_key_rules SET model_key = 'gpu_amd' "
                "WHERE category = 'gpu' AND is_fallback"
            )
        report = assign_model_keys(connection, ROOT)
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT count(*) FROM components c "
                "JOIN gpu_specs g ON g.component_id = c.id "
                "WHERE g.chip_manufacturer = 'intel' "
                "AND c.model_key = 'gpu_amd'"
            )
            assert cursor.fetchone()[0] == 48
        gpu = next(
            item
            for item in report["fallback"]["by_category"]
            if item["category"] == "gpu"
        )
        assert gpu == {
            "category": "gpu",
            "label": "GPU",
            "count": 48,
            "model_key": "gpu_amd",
        }
    finally:
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE model_key_rules SET model_key = 'gpu_generic' "
                "WHERE category = 'gpu' AND is_fallback"
            )
        assign_model_keys(connection, ROOT)


def test_clave_fuera_del_anexo_bloquea_sin_escribir(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]

    class Rollback(Exception):
        pass

    # Regla directa con una clave que no existe en el anexo A.
    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(
                    "INSERT INTO model_key_rules "
                    "(category, priority, condition, model_key, is_fallback, "
                    "notes) VALUES ('gpu', 950, "
                    "'{\"chip_manufacturer\": [\"intel\"]}'::jsonb, "
                    "'gpu_intel', false, 'prueba de clave inválida')"
                )
            with pytest.raises(ModelKeyRulesError, match="fuera del anexo"):
                assign_model_keys(connection, ROOT)
            raise Rollback

    # Regla de respaldo con una clave que no existe en el anexo A.
    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(
                    "UPDATE model_key_rules SET model_key = 'gpu_intel' "
                    "WHERE category = 'gpu' AND is_fallback"
                )
            with pytest.raises(ModelKeyRulesError, match="fuera del anexo"):
                assign_model_keys(connection, ROOT)
            raise Rollback

    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT count(*) FROM components WHERE model_key = 'gpu_intel'"
        )
        assert cursor.fetchone()[0] == 0
        cursor.execute(
            "SELECT count(*) FROM model_key_rules WHERE model_key = 'gpu_intel'"
        )
        assert cursor.fetchone()[0] == 0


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
        } == {
            "mobo_msi": 2131,
            "mobo_gigabyte": 1094,
            "mobo_asrock": 899,
            "mobo_intel": 91,
            "mobo_evga": 82,
            "mobo_zotac": 37,
            "mobo_nzxt": 22,
            "mobo_generic": 617,
        }
        assert motherboard["fallback"] == 617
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
        assert cursor.fetchone()[0] == 4973


def test_sin_respaldo_bloquea_antes_de_dejar_null(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]

    class Rollback(Exception):
        pass

    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(
                    "DELETE FROM model_key_rules "
                    "WHERE category = 'memory' AND is_fallback"
                )
            with pytest.raises(ModelKeyRulesError, match="sin regla ni respaldo"):
                assign_model_keys(connection, ROOT)
            raise Rollback

    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT count(*) FROM components "
            "WHERE category = 'memory' AND model_key IS NOT NULL"
        )
        assert cursor.fetchone()[0] == 13553


def test_informe_versionado_esta_actualizado(assigned: dict[str, Any]) -> None:
    stored = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    assert stored == assigned["report"]


def _insert_rule_snapshot(connection: Any, snapshot: Any) -> None:
    """Carga una versión anterior completa de reglas en la base de prueba."""

    from psycopg.types.json import Jsonb

    with connection.cursor() as cursor:
        for rule in snapshot.rules:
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


def test_sembrar_actualiza_reglas_anteriores_y_conserva_ediciones(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    previous = next(
        item for item in load_rule_history(ROOT) if item.version == 3
    )

    class Rollback(Exception):
        pass

    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute("DELETE FROM model_key_rules")
            _insert_rule_snapshot(connection, previous)
            # Una regla antigua editada por el usuario y una regla propia.
            with connection.cursor() as cursor:
                cursor.execute(
                    "UPDATE model_key_rules SET model_key = 'gpu_amd', "
                    "notes = 'personalizada' "
                    "WHERE category = 'gpu' AND priority = 900"
                )
                cursor.execute(
                    "INSERT INTO model_key_rules "
                    "(category, priority, condition, model_key, is_fallback, "
                    "notes) VALUES ('psu', 500, '{}'::jsonb, 'psu_generic', "
                    "false, 'propia')"
                )

            result = seed_model_key_rules(connection, ROOT)
            # 9 reglas nuevas, 5 respaldos antiguos sin editar y 2 reglas
            # personalizadas que no se tocan.
            assert result.inserted == 9
            assert result.updated == 5
            assert result.removed == 0
            assert result.preserved == 2

            with connection.cursor() as cursor:
                cursor.execute("SELECT count(*) FROM model_key_rules")
                assert cursor.fetchone()[0] == 30
                cursor.execute(
                    "SELECT model_key, notes FROM model_key_rules "
                    "WHERE category = 'gpu' AND priority = 900"
                )
                assert cursor.fetchone() == ("gpu_amd", "personalizada")
                cursor.execute(
                    "SELECT model_key, notes FROM model_key_rules "
                    "WHERE category = 'memory' AND priority = 900"
                )
                assert cursor.fetchone() == (
                    "ram_generic",
                    "Respaldo: iluminación no declarada usa la RAM genérica "
                    "(M4). Es representación visual, no afirma ausencia de "
                    "RGB.",
                )
            # Con ediciones, la versión real no es 4.
            assert (
                detect_rule_version(
                    load_model_key_rules(connection), ROOT
                )
                is None
            )
            raise Rollback


def test_sembrar_detecta_conflicto_semantico_sin_escribir(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    previous = next(item for item in load_rule_history(ROOT) if item.version == 3)

    class Rollback(Exception):
        pass

    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute("DELETE FROM model_key_rules")
            _insert_rule_snapshot(connection, previous)
            with connection.cursor() as cursor:
                cursor.execute(
                    "INSERT INTO model_key_rules "
                    "(category, priority, condition, model_key, is_fallback, notes) "
                    "VALUES ('motherboard', 35, '{\"brand\": [\"Gigabyte\"]}'::jsonb, "
                    "'mobo_asus', false, 'personalizada')"
                )
                cursor.execute("SELECT * FROM model_key_rules ORDER BY id")
                before = cursor.fetchall()
            with pytest.raises(ModelKeyRulesError, match="conflicto"):
                seed_model_key_rules(connection, ROOT)
            with connection.cursor() as cursor:
                cursor.execute("SELECT * FROM model_key_rules ORDER BY id")
                assert cursor.fetchall() == before
            raise Rollback


def test_sembrar_conserva_precedencia_y_cobertura(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    previous = next(item for item in load_rule_history(ROOT) if item.version == 3)

    class Rollback(Exception):
        pass

    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute("DELETE FROM model_key_rules")
            _insert_rule_snapshot(connection, previous)
            with connection.cursor() as cursor:
                cursor.execute(
                    "INSERT INTO model_key_rules "
                    "(category, priority, condition, model_key, is_fallback, notes) "
                    "VALUES ('motherboard', 25, '{\"brand\": [\"Gigabyte\"]}'::jsonb, "
                    "'mobo_asus', false, 'personalizada')"
                )
            seed_model_key_rules(connection, ROOT)
            rules = load_model_key_rules(connection)
            rows = [
                ComponentValues(component_id=1, category="motherboard", values={"brand": "Gigabyte"}),
                ComponentValues(component_id=2, category="motherboard", values={"brand": "ASRock"}),
            ]
            assignments, unassigned = assign_components(rows, rules)
            assert not unassigned
            assert [item.rule.model_key for item in assignments] == ["mobo_asus", "mobo_asrock"]
            raise Rollback


def test_informe_no_atribuye_version_actual_a_reglas_antiguas(
    assigned: dict[str, Any],
) -> None:
    connection = assigned["connection"]
    previous = next(
        item for item in load_rule_history(ROOT) if item.version == 3
    )
    current_version, _current_rules = load_rule_seed(ROOT)

    class Rollback(Exception):
        pass

    with pytest.raises(Rollback):
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute("DELETE FROM model_key_rules")
            _insert_rule_snapshot(connection, previous)

            assert (
                detect_rule_version(
                    load_model_key_rules(connection), ROOT
                )
                == 3
            )
            stale = assign_model_keys(connection, ROOT)
            # Asignar no reseembra una tabla poblada: el informe dice 3.
            assert stale["rule_source"] == {
                "path": "model_key/reglas.json",
                "version": 3,
                "seed_version": current_version,
                "matches_seed": False,
                "rules": 20,
            }

            result = seed_model_key_rules(connection, ROOT)
            assert result.inserted == 9
            assert result.updated == 6
            assert result.preserved == 0

            fresh = assign_model_keys(connection, ROOT)
            assert fresh["rule_source"] == {
                "path": "model_key/reglas.json",
                "version": current_version,
                "seed_version": current_version,
                "matches_seed": True,
                "rules": 29,
            }
            raise Rollback
