"""Pruebas de la carga del catálogo (spec 1.5)."""

from __future__ import annotations

import json
import os
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from pc_builder_data.carga import (
    REPORT_PATH,
    BrandUnknown,
    BrandVocabulary,
    UnknownBrandError,
    _build_records,
    component_brand,
    load_brand_vocabulary,
    load_catalog,
    map_case_specs,
    map_cooler_specs,
    map_cpu_specs,
    map_gpu_specs,
    map_memory_specs,
    map_motherboard_specs,
    map_psu_specs,
    map_storage_specs,
    parse_price,
    source_record_id,
    source_stale_since,
    validate_source,
)

ROOT = Path(__file__).resolve().parents[1]
JSON_DIR = ROOT / "congelado" / "pcpart" / "data" / "json"
SOURCE_PATH = ROOT / "fuentes.json"


def pcpart_source() -> dict[str, Any]:
    payload = json.loads(SOURCE_PATH.read_text(encoding="utf-8"))
    return next(
        source for source in payload["sources"] if source["id"] == "pcpart"
    )


def test_precio_faltante_es_nulo_y_no_cero() -> None:
    assert parse_price(None) is None
    assert parse_price(0) == Decimal("0.00")
    assert parse_price(12.5) == Decimal("12.50")
    assert parse_price(-1) is None
    assert parse_price("12,50") is None


def test_identificador_de_registro_estable_por_archivo_y_posicion() -> None:
    assert source_record_id("cpu.json", 0) == "cpu#0"
    assert source_record_id("video-card.json", 12) == "video-card#12"


def test_marca_compuesta_se_resuelve_completa() -> None:
    vocabulary = load_brand_vocabulary(ROOT)
    assert component_brand("Lian Li Lancool 207", vocabulary) == "Lian Li"
    assert (
        component_brand("Cooler Master MasterBox Q300L", vocabulary)
        == "Cooler Master"
    )
    assert (
        component_brand("Fractal Design North", vocabulary)
        == "Fractal Design"
    )
    assert component_brand("In Win CE685", vocabulary) == "In Win"
    assert (
        component_brand("be quiet! Pure Base 500DX", vocabulary)
        == "be quiet!"
    )
    assert (
        component_brand("Western Digital WD_Black SN850X", vocabulary)
        == "Western Digital"
    )
    assert component_brand("SK Hynix Platinum P41", vocabulary) == "SK Hynix"
    assert component_brand("Club 3D royalQueen", vocabulary) == "Club 3D"
    assert (
        component_brand("PC Power & Cooling Silencer", vocabulary)
        == "PC Power & Cooling"
    )
    assert component_brand("MSI GeForce RTX 3060", vocabulary) == "MSI"


def test_vocabulario_prioriza_el_prefijo_compuesto_mas_largo() -> None:
    vocabulary = BrandVocabulary(
        version=1,
        single=frozenset({"pc", "cooler", "master"}),
        compound={"pc cooler": "PC Cooler", "cooler master": "Cooler Master"},
        max_tokens=2,
    )
    assert component_brand("PC Cooler RZ400", vocabulary) == "PC Cooler"
    assert component_brand("Cooler Master Hyper", vocabulary) == "Cooler Master"
    assert component_brand("Master Thing", vocabulary) == "Master"
    assert component_brand("Desconocida 1", vocabulary) is None


def test_marca_sin_evidencia_queda_desconocida() -> None:
    vocabulary = load_brand_vocabulary(ROOT)
    # Fragmento de marca compuesta: no se acepta el token suelto.
    assert component_brand("Lian Foo 9000", vocabulary) is None
    assert component_brand("Cooler Foo", vocabulary) is None
    # Un nombre que no empieza por una marca conocida no se inventa.
    assert component_brand("16 GB DDR4 3200", vocabulary) is None
    assert component_brand("The Ultimate Case", vocabulary) is None
    assert component_brand("", vocabulary) is None


def test_vocabulario_cubre_todas_las_piezas_del_catalogo() -> None:
    vocabulary = load_brand_vocabulary(ROOT)
    records, source_rows, _discarded, unknown = _build_records(
        ROOT, vocabulary
    )
    assert unknown == []
    assert len(records) == sum(source_rows.values()) == 45951


def test_marca_desconocida_bloquea_por_esquema_not_null() -> None:
    unknown = [
        BrandUnknown(category="cpu", record_id="cpu#7", name="Mystery X"),
        BrandUnknown(category="gpu", record_id="video-card#9", name="Raro Y"),
    ]
    with pytest.raises(UnknownBrandError) as error:
        raise UnknownBrandError(unknown)
    message = str(error.value)
    assert "2 piezas sin marca" in message
    assert "components.brand" in message
    assert "NOT NULL" in message
    assert "cpu#7" in message
    assert "video-card#9" in message


def test_registra_marcas_desconocidas_para_revision(
    tmp_path: Path,
) -> None:
    vocabulary = BrandVocabulary(
        version=1,
        single=frozenset({"acme"}),
        compound={},
        max_tokens=1,
    )
    files = {
        "cpu": "cpu.json",
        "motherboard": "motherboard.json",
        "memory": "memory.json",
        "gpu": "video-card.json",
        "case": "case.json",
        "psu": "power-supply.json",
        "cooler": "cpu-cooler.json",
        "storage": "internal-hard-drive.json",
    }
    directory = tmp_path / "congelado" / "pcpart" / "data" / "json"
    directory.mkdir(parents=True)
    for category, file_name in files.items():
        name = "Mystery 9000" if category == "gpu" else "Acme Thing"
        (directory / file_name).write_text(
            json.dumps([{"name": name}]), encoding="utf-8"
        )
    records, source_rows, discarded, unknown = _build_records(
        tmp_path, vocabulary
    )
    assert source_rows["gpu"] == 1
    assert len(records) == 7
    assert not discarded
    assert unknown == [
        BrandUnknown(
            category="gpu",
            record_id="video-card#0",
            name="Mystery 9000",
        )
    ]


def test_cpu_no_infiere_socket_ni_ausencia_de_graficos() -> None:
    assert map_cpu_specs(
        {"tdp": 65, "graphics": "Radeon"}
    ) == {
        "socket": None,
        "tdp_w": 65,
        "integrated_graphics": "Radeon",
    }
    assert map_cpu_specs({"tdp": 12.5, "graphics": ""}) == {
        "socket": None,
        "tdp_w": None,
        "integrated_graphics": None,
    }
    assert map_cpu_specs({"tdp": -1, "graphics": None}) == {
        "socket": None,
        "tdp_w": None,
        "integrated_graphics": None,
    }


def test_placa_mapea_formatos_del_catalogo() -> None:
    assert map_motherboard_specs(
        {
            "socket": "AM5",
            "form_factor": "Micro ATX",
            "memory_slots": 4,
            "max_memory": 192,
        }
    ) == {
        "socket": "AM5",
        "memory_type": None,
        "form_factor": "micro_atx",
        "memory_slots": 4,
        "max_memory_gb": 192,
        "m2_slots": None,
        "sata_ports": None,
    }
    with pytest.raises(ValueError, match="form_factor"):
        map_motherboard_specs({"form_factor": "BTX"})


def test_ram_deriva_tipo_y_capacidad_sin_inventar() -> None:
    assert map_memory_specs(
        {"speed": [5, 6000], "modules": [2, 16]}
    ) == {
        "memory_type": "ddr5",
        "module_count": 2,
        "capacity_gb": 32,
        "speed_mhz": 6000,
        "lighting": None,
    }
    assert map_memory_specs({"speed": 6000, "modules": [2, 16]}) == {
        "memory_type": None,
        "module_count": 2,
        "capacity_gb": 32,
        "speed_mhz": None,
        "lighting": None,
    }
    assert map_memory_specs({"speed": [4, 3200], "modules": [0, 16]}) == {
        "memory_type": "ddr4",
        "module_count": None,
        "capacity_gb": None,
        "speed_mhz": 3200,
        "lighting": None,
    }


def test_gpu_deriva_fabricante_del_chip_y_conserva_longitud() -> None:
    assert map_gpu_specs(
        {"chipset": "GeForce RTX 3060 12GB", "length": 235}
    ) == {
        "chip_manufacturer": "nvidia",
        "length_mm": 235,
        "power_consumption_w": None,
    }
    assert map_gpu_specs({"chipset": "Mystery 9000", "length": None}) == {
        "chip_manufacturer": None,
        "length_mm": None,
        "power_consumption_w": None,
    }


def test_gabinete_no_infiere_compatibilidad() -> None:
    assert map_case_specs(
        {"type": "ATX Mid Tower", "external_volume": 45}
    ) == {
        "supported_motherboard_form_factors": None,
        "max_gpu_length_mm": None,
        "max_cooler_height_mm": None,
        "supported_radiators_mm": None,
    }


def test_fuente_conserva_potencia_y_certificacion() -> None:
    assert map_psu_specs({"wattage": 750, "efficiency": "gold"}) == {
        "wattage_w": 750,
        "efficiency_certification": "gold",
    }
    assert map_psu_specs({"wattage": 750, "efficiency": None}) == {
        "wattage_w": 750,
        "efficiency_certification": None,
    }


def test_cooler_sin_tamano_no_se_asume_de_aire() -> None:
    assert map_cooler_specs({"size": 240}) == {
        "cooler_type": "liquid",
        "air_height_mm": None,
        "radiator_size_mm": 240,
        "supported_sockets": None,
    }
    assert map_cooler_specs({"size": None}) == {
        "cooler_type": None,
        "air_height_mm": None,
        "radiator_size_mm": None,
        "supported_sockets": None,
    }


def test_almacenamiento_mapea_interfaz_y_formato() -> None:
    assert map_storage_specs(
        {"interface": "M.2 PCIe 4.0 X4", "form_factor": "M.2-2280"}
    ) == {"interface": "nvme", "form_factor": "m2"}
    assert map_storage_specs(
        {"interface": "SATA 6.0 Gb/s", "form_factor": 2.5}
    ) == {"interface": "sata", "form_factor": "2.5"}
    with pytest.raises(ValueError, match="interface"):
        map_storage_specs({"interface": "FireWire", "form_factor": "M.2-2280"})


def test_corte_general_sale_de_la_fuente() -> None:
    assert (
        source_stale_since({"notes": "Desactualizado desde mayo de 2024."})
        == "2024-05"
    )
    with pytest.raises(RuntimeError, match="fecha de corte"):
        source_stale_since({"notes": "sin fecha"})


def test_fuente_debe_estar_aprobada_y_coincidir_con_la_huella() -> None:
    source = {
        "id": "pcpart",
        "approved_for_load": True,
        "hash": "abc",
        "hash_algorithm": "sha256",
        "hash_scope": "tree",
    }
    validate_source(source, "abc")
    with pytest.raises(RuntimeError, match="no está aprobada"):
        validate_source({**source, "approved_for_load": False}, "abc")
    with pytest.raises(RuntimeError, match="huella"):
        validate_source(source, "def")
    with pytest.raises(RuntimeError, match="algoritmo"):
        validate_source({**source, "hash_algorithm": "md5"}, "abc")


# --- Pruebas reales contra PostgreSQL -------------------------------------


def database_required() -> bool:
    value = os.environ.get("REQUIRE_TEST_DATABASE", "").strip()
    return bool(value) and value.lower() != "false"


@pytest.fixture(scope="module")
def catalog() -> dict[str, Any]:
    url = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not url:
        if database_required():
            pytest.fail(
                "falta TEST_DATABASE_URL: REQUIRE_TEST_DATABASE exige las "
                "pruebas PostgreSQL de 1.5"
            )
        pytest.skip("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de 1.5")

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
        connection.commit()

        first = load_catalog(connection, ROOT)
        second = load_catalog(connection, ROOT)

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT code, id FROM data_sources ORDER BY id"
            )
            sources = cursor.fetchall()
            cursor.execute(
                "SELECT category, count(*) FROM components GROUP BY category"
            )
            counts = dict(cursor.fetchall())

        yield {
            "connection": connection,
            "first": first,
            "second": second,
            "sources": sources,
            "counts": counts,
        }
    finally:
        connection.rollback()
        connection.close()


def test_carga_repetida_no_duplica(catalog: dict[str, Any]) -> None:
    assert catalog["first"] == catalog["second"]
    assert catalog["counts"] == {
        "cpu": 1413,
        "gpu": 6636,
        "motherboard": 4973,
        "memory": 13553,
        "case": 6626,
        "psu": 3438,
        "cooler": 2851,
        "storage": 6461,
    }
    assert catalog["sources"] == [("pcpart", 1)]


def test_conteos_coinciden_con_la_fuente_congelada(
    catalog: dict[str, Any],
) -> None:
    report = catalog["first"]
    expected = {
        "cpu": 1413,
        "gpu": 6636,
        "motherboard": 4973,
        "memory": 13553,
        "case": 6626,
        "psu": 3438,
        "cooler": 2851,
        "storage": 6461,
    }
    loaded = {item["category"]: item["loaded"] for item in report["categories"]}
    assert loaded == expected
    assert report["totals"]["loaded"] == sum(expected.values()) == 45951
    assert report["totals"]["discarded"] == 0


def test_cada_pieza_conserva_su_fuente(catalog: dict[str, Any]) -> None:
    connection = catalog["connection"]
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT count(*)
            FROM components c
            JOIN data_sources s ON s.id = c.source_id
            WHERE s.code = 'pcpart'
            """
        )
        assert cursor.fetchone()[0] == 45951
        cursor.execute(
            "SELECT count(*) FROM components WHERE source_id IS NULL"
        )
        assert cursor.fetchone()[0] == 0


def test_precio_faltante_queda_nulo(catalog: dict[str, Any]) -> None:
    connection = catalog["connection"]
    files = {
        "cpu": "cpu.json",
        "gpu": "video-card.json",
        "motherboard": "motherboard.json",
        "memory": "memory.json",
        "case": "case.json",
        "psu": "power-supply.json",
        "cooler": "cpu-cooler.json",
        "storage": "internal-hard-drive.json",
    }
    with connection.cursor() as cursor:
        for category, file_name in files.items():
            rows = json.loads(
                (JSON_DIR / file_name).read_text(encoding="utf-8")
            )
            missing = sum(1 for row in rows if row.get("price") is None)
            cursor.execute(
                """
                SELECT count(*) FILTER (WHERE reference_price IS NULL),
                       count(*) FILTER (WHERE reference_price = 0)
                FROM components
                WHERE category = %s
                """,
                (category,),
            )
            nulls, zeros = cursor.fetchone()
            assert nulls == missing, category
            assert zeros == sum(
                1 for row in rows if row.get("price") == 0
            ), category


FIELD_COLUMNS = {
    "cpu": {
        "socket": "socket",
        "tdp": "tdp_w",
        "integrated_graphics": "integrated_graphics",
    },
    "motherboard": {
        "socket": "socket",
        "memory_type": "memory_type",
        "form_factor": "form_factor",
        "memory_slots": "memory_slots",
        "max_memory": "max_memory_gb",
        "m2_slots": "m2_slots",
        "sata_ports": "sata_ports",
    },
    "memory": {
        "type": "memory_type",
        "module_count": "module_count",
        "capacity_gb": "capacity_gb",
        "speed_mhz": "speed_mhz",
        "lighting": "lighting",
    },
    "gpu": {
        "chip_manufacturer": "chip_manufacturer",
        "length_mm": "length_mm",
        "power_consumption_w": "power_consumption_w",
    },
    "case": {
        "supported_motherboard_form_factors": "supported_motherboard_form_factors",
        "max_gpu_length_mm": "max_gpu_length_mm",
        "max_cooler_height_mm": "max_cooler_height_mm",
        "supported_radiators": "supported_radiators_mm",
    },
    "psu": {
        "wattage": "wattage_w",
        "efficiency_certification": "efficiency_certification",
    },
    "cooler": {
        "type": "cooler_type",
        "air_height_mm": "air_height_mm",
        "radiator_size_mm": "radiator_size_mm",
        "supported_sockets": "supported_sockets",
    },
    "storage": {"interface": "interface", "form_factor": "form_factor"},
}

SPEC_TABLES = {
    "cpu": "cpu_specs",
    "motherboard": "motherboard_specs",
    "memory": "memory_specs",
    "gpu": "gpu_specs",
    "case": "case_specs",
    "psu": "psu_specs",
    "cooler": "cooler_specs",
    "storage": "storage_specs",
}

INFORME_1_2 = {
    "cpu": "cpu",
    "motherboard": "motherboard",
    "memory": "memory",
    "gpu": "video_card",
    "case": "case",
    "psu": "power_supply",
    "cooler": "cpu_cooler",
    "storage": "storage",
}


def test_campos_no_verificables_quedan_nulos(catalog: dict[str, Any]) -> None:
    informe = json.loads(
        (ROOT / "informes" / "1.2-cobertura-compatibilidad.json").read_text(
            encoding="utf-8"
        )
    )
    usable = {
        f"{category['id']}.{field['id']}": field["usable"]
        for category in informe["categories"]
        for field in category["fields"]
    }
    connection = catalog["connection"]
    with connection.cursor() as cursor:
        for category, fields in FIELD_COLUMNS.items():
            table = SPEC_TABLES[category]
            for field_id, column in fields.items():
                cursor.execute(
                    f"""
                    SELECT count(*)
                    FROM {table} s
                    JOIN components c ON c.id = s.component_id
                    WHERE c.category = %s AND s.{column} IS NOT NULL
                    """,
                    (category,),
                )
                expected = usable[f"{INFORME_1_2[category]}.{field_id}"]
                assert cursor.fetchone()[0] == expected, (
                    category,
                    field_id,
                )
        cursor.execute("SELECT count(*) FROM component_power_connectors")
        assert cursor.fetchone()[0] == 0


def test_resumen_de_completitud_y_corte(catalog: dict[str, Any]) -> None:
    report = catalog["first"]
    assert report["data_cutoff"] == {
        "stale_since": "2024-05",
        "covers_pieces_after": False,
        "per_category_dates": False,
        "note": pcpart_source()["notes"],
    }
    categories = {item["category"]: item for item in report["categories"]}
    assert categories["storage"]["complete_compatibility"] == 6461
    for category in (
        "cpu",
        "gpu",
        "motherboard",
        "memory",
        "case",
        "psu",
        "cooler",
    ):
        assert categories[category]["complete_compatibility"] == 0, category
    for item in report["categories"]:
        # La fuente no publica fecha por pieza ni por categoría: no se
        # afirma 2024-05 por categoría. El corte general va separado.
        assert item["latest_data_date"] is None, item["category"]
        assert item["latest_data_date_status"] == "unknown"
        assert item["brand_unknown"] == 0
    assert report["brands"]["unknown"] == 0
    assert report["brands"]["resolved"] == 45951
    assert categories["storage"]["missing_fields"] == []
    for category in (
        "cpu",
        "gpu",
        "motherboard",
        "memory",
        "case",
        "psu",
        "cooler",
    ):
        assert categories[category]["missing_fields"], category


def test_reporte_conserva_la_cita_exacta_de_la_fuente(
    catalog: dict[str, Any],
) -> None:
    source = pcpart_source()
    report = catalog["first"]
    assert report["source"]["citation"] == source["cita_informe"]
    assert report["source"]["id"] == "pcpart"
    assert report["source"]["hash"] == source["hash"]
    assert report["source"]["license_verification"] == "partial"
    assert "specs-tpu" in report["source"]["excluded"]


def test_informe_versionado_esta_actualizado(catalog: dict[str, Any]) -> None:
    stored = json.loads(
        (ROOT / REPORT_PATH).read_text(encoding="utf-8")
    )
    assert stored == catalog["first"]
