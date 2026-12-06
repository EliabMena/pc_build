import json
from pathlib import Path

import pytest

from pc_builder_data.cobertura import REPORT_PATH, build_report

ROOT = Path(__file__).resolve().parents[1]

EXPECTED_FIELDS = {
    "cpu": {"socket", "tdp", "integrated_graphics"},
    "motherboard": {
        "socket",
        "memory_type",
        "form_factor",
        "memory_slots",
        "max_memory",
        "m2_slots",
        "sata_ports",
    },
    "memory": {
        "type",
        "module_count",
        "capacity_gb",
        "speed_mhz",
        "lighting",
    },
    "video_card": {
        "chip_manufacturer",
        "length_mm",
        "power_consumption_w",
        "power_connectors",
    },
    "case": {
        "supported_motherboard_form_factors",
        "max_gpu_length_mm",
        "max_cooler_height_mm",
        "supported_radiators",
    },
    "power_supply": {"wattage", "efficiency_certification", "connectors"},
    "cpu_cooler": {
        "type",
        "air_height_mm",
        "radiator_size_mm",
        "supported_sockets",
    },
    "storage": {"interface", "form_factor"},
}

ABSENT_FIELDS = {
    "cpu.socket",
    "motherboard.memory_type",
    "motherboard.m2_slots",
    "motherboard.sata_ports",
    "memory.lighting",
    "video_card.power_consumption_w",
    "video_card.power_connectors",
    "case.max_gpu_length_mm",
    "case.max_cooler_height_mm",
    "case.supported_radiators",
    "power_supply.connectors",
    "cpu_cooler.air_height_mm",
    "cpu_cooler.supported_sockets",
}


@pytest.fixture(scope="session")
def report() -> dict:
    return build_report(ROOT)


def field_index(report: dict) -> dict[str, dict]:
    return {
        f"{category['id']}.{field['id']}": field
        for category in report["categories"]
        for field in category["fields"]
    }


def test_categorias_y_campos_del_spec(report: dict) -> None:
    categories = {category["id"]: category for category in report["categories"]}
    assert set(categories) == set(EXPECTED_FIELDS)
    for category_id, expected in EXPECTED_FIELDS.items():
        fields = {field["id"] for field in categories[category_id]["fields"]}
        assert fields == expected


def test_conteos_reales_de_piezas(report: dict) -> None:
    counts = {
        category["id"]: category["piece_count"]
        for category in report["categories"]
    }
    assert counts == {
        "cpu": 1413,
        "motherboard": 4973,
        "memory": 13553,
        "video_card": 6636,
        "case": 6626,
        "power_supply": 3438,
        "cpu_cooler": 2851,
        "storage": 6461,
    }


def test_campos_presentes_tienen_cobertura_real(report: dict) -> None:
    index = field_index(report)
    assert index["cpu.tdp"]["coverage_pct"] == 100.0
    assert index["cpu.tdp"]["usable"] == 1413
    assert index["motherboard.socket"]["coverage_pct"] == 100.0
    assert index["memory.module_count"]["coverage_pct"] == 100.0
    assert index["storage.interface"]["coverage_pct"] == 100.0
    assert index["video_card.length_mm"]["coverage_pct"] == 90.05
    assert index["video_card.length_mm"]["usable"] == 5976
    assert index["power_supply.efficiency_certification"]["coverage_pct"] == 88.07
    assert index["power_supply.efficiency_certification"]["usable"] == 3028
    assert index["memory.speed_mhz"]["coverage_pct"] == 99.97
    assert index["memory.speed_mhz"]["usable"] == 13549


def test_campos_ausentes_quedan_no_verificables(report: dict) -> None:
    index = field_index(report)
    for key in ABSENT_FIELDS:
        field = index[key]
        assert field["coverage_pct"] == 0.0, key
        assert field["decision"] == "not_verifiable", key
        assert field["notes"], key


def test_inferencias_documentadas(report: dict) -> None:
    index = field_index(report)

    graphics = index["cpu.integrated_graphics"]
    assert graphics["direct"] == 621
    assert graphics["inferred"] == 792
    assert graphics["coverage_pct"] == 100.0
    assert graphics["decision"] == "infer"
    assert graphics["rule"]

    memory_type = index["memory.type"]
    assert memory_type["usable"] == 13549
    assert memory_type["inferred"] == 13549
    assert memory_type["coverage_pct"] == 99.97
    assert memory_type["decision"] == "infer"
    assert memory_type["rule"]

    vendor = index["video_card.chip_manufacturer"]
    assert vendor["usable"] == 6636
    assert vendor["coverage_pct"] == 100.0
    assert vendor["decision"] == "infer"
    assert vendor["rule"]

    case_formats = index["case.supported_motherboard_form_factors"]
    assert case_formats["usable"] == 6484
    assert case_formats["coverage_pct"] == 97.86
    assert case_formats["decision"] == "infer"
    assert case_formats["rule"]

    cooler_type = index["cpu_cooler.type"]
    assert cooler_type["usable"] == 2851
    assert cooler_type["coverage_pct"] == 100.0
    assert cooler_type["decision"] == "infer"
    assert cooler_type["rule"]

    radiator = index["cpu_cooler.radiator_size_mm"]
    assert radiator["usable"] == 1293
    assert radiator["applicable_total"] == 1293
    assert radiator["applicable_coverage_pct"] == 100.0
    assert radiator["decision"] == "direct"
    assert radiator["low_coverage"] is False


def test_toda_cobertura_baja_tiene_decision_fundamentada(report: dict) -> None:
    index = field_index(report)
    for key, field in index.items():
        assert field["decision"] in {
            "direct",
            "infer",
            "complete",
            "not_verifiable",
        }, key
        if field["low_coverage"]:
            assert field["decision"], key
            assert field["notes"], key
        if field["decision"] == "infer":
            assert field["rule"], key
            assert field["confidence"] in {"alta", "media", "baja"}, key
        if field["decision"] == "not_verifiable":
            assert field["notes"], key


def test_conteos_y_porcentajes_coherentes(report: dict) -> None:
    for category in report["categories"]:
        for field in category["fields"]:
            assert field["direct"] + field["inferred"] == field["usable"]
            assert field["usable"] + field["missing"] == field["total"]
            assert field["coverage_pct"] == round(
                100.0 * field["usable"] / field["total"], 2
            )
            assert field["direct_pct"] == round(
                100.0 * field["direct"] / field["total"], 2
            )
            assert field["missing_pct"] == round(
                100.0 * field["missing"] / field["total"], 2
            )


def test_reglas_del_validador_24(report: dict) -> None:
    rules = {rule["id"]: rule for rule in report["validator_rules"]}
    assert set(rules) == set(range(1, 12))

    assert rules[3]["coverage_pct"] == 100.0
    assert rules[3]["status"] == "verifiable"

    assert rules[4]["coverage_pct"] == 93.33
    assert rules[4]["status"] == "mostly_verifiable"

    assert rules[11]["coverage_pct"] == 100.0
    assert rules[11]["status"] == "verifiable"

    for rule_id in (1, 2, 5, 6, 7, 8, 9, 10):
        assert rules[rule_id]["coverage_pct"] == 0.0
        assert rules[rule_id]["status"] == "not_verifiable"

    assert report["summary"]["rules_not_verifiable_for_majority"] == [
        1,
        2,
        5,
        6,
        7,
        8,
        9,
        10,
    ]
    assert report["summary"]["rules_verifiable_with_inference"] == [11]
    assert report["summary"]["rules_mostly_verifiable"] == [4]
    for rule in rules.values():
        assert rule["notes"]


def test_informe_versionado_esta_actualizado(report: dict) -> None:
    path = ROOT / REPORT_PATH
    assert path.is_file()
    stored = json.loads(path.read_text(encoding="utf-8"))
    assert stored == report


def test_reporte_solo_usa_pcpart(report: dict) -> None:
    source = report["source"]
    assert source["id"] == "pcpart"
    assert source["commit"] == "c52a04ca9465c83997ed335f7767b09a2005dd26"
    assert "No se descargó" in source["specs_tpu"]
    assert source["license"]


def test_no_hay_campos_duplicados(report: dict) -> None:
    keys = [
        f"{category['id']}.{field['id']}"
        for category in report["categories"]
        for field in category["fields"]
    ]
    assert len(keys) == len(set(keys))
    assert len(keys) == report["summary"]["fields"]


def test_resumen_de_campos_sin_datos(report: dict) -> None:
    summary = report["summary"]
    assert set(summary["fields_fully_missing"]) == ABSENT_FIELDS
    assert summary["fields"] == 32
    assert summary["categories"] == 8
    assert "memory.speed_mhz" in summary["fields_with_unverifiable_values"]
    assert "memory.type" not in summary["fields_with_unverifiable_values"]
