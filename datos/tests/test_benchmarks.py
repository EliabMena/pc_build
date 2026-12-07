"""Pruebas de benchmarks y puntajes (spec 1.6)."""

from __future__ import annotations

import json
import os
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from pc_builder_data.benchmarks import (
    MAX_PLAUSIBLE_FPS,
    REPORT_PATH,
    FpsRecord,
    _group_suspicious,
    _series_cpu,
    _series_gpu,
    build_identity_indexes,
    load_benchmarks,
    parse_blender,
    parse_gpucheck,
    parse_openml,
    quality,
    resolution,
)
from pc_builder_data.carga import load_catalog
from pc_builder_data.juegos import is_approved, load_proposal

ROOT = Path(__file__).resolve().parents[1]
SOURCE_PATH = ROOT / "fuentes.json"


class FakeIndexes:
    """Resuelve solo los nombres que la prueba define."""

    def __init__(self, gpu: dict[str, str], cpu: dict[str, str]) -> None:
        self._gpu = gpu
        self._cpu = cpu

    def gpu_identity(self, raw: str) -> str | None:
        return self._gpu.get(raw)

    def cpu_identity(self, raw: str) -> str | None:
        return self._cpu.get(raw)


def test_resolucion_y_calidad_se_normalizan() -> None:
    assert resolution("1080.0") == "1920x1080"
    assert resolution(1440) == "2560x1440"
    assert resolution("3440x1440") == "3440x1440"
    assert resolution("8K") is None
    assert quality("med") == "medium"
    assert quality("max") == "ultra"
    assert quality("high") == "high"
    assert quality("cinematic") is None


def test_openml_guarda_punto_y_no_inventa_rango() -> None:
    indexes = FakeIndexes(
        {"NVIDIA GeForce RTX 2080 Ti": "NVIDIA GeForce RTX 2080 Ti"},
        {"Intel Core i9-9900K": "Intel Core i9-9900K"},
    )
    result = parse_openml(
        [
            {
                "GpuName": "NVIDIA GeForce RTX 2080 Ti",
                "CpuName": "Intel Core i9-9900K",
                "GameName": "callOfDutyWW2",
                "GameResolution": 1080.0,
                "GameSetting": "med",
                "FPS": 225.3,
            },
            {
                "GpuName": "GPU desconocida",
                "CpuName": "Intel Core i9-9900K",
                "GameName": "callOfDutyWW2",
                "GameResolution": 1080.0,
                "GameSetting": "med",
                "FPS": 100.0,
            },
            {
                "GpuName": "NVIDIA GeForce RTX 2080 Ti",
                "CpuName": "Intel Core i9-9900K",
                "GameName": "callOfDutyWW2",
                "GameResolution": 1080.0,
                "GameSetting": "med",
                "FPS": -1,
            },
        ],
        indexes,
    )
    first = result.fps[0]
    assert first.fps_min == first.fps_max == Decimal("225.30")
    assert first.measurement_type == "measured"
    assert first.resolution == "1920x1080"
    assert first.quality == "medium"
    assert first.source_record_id == "dataset_44992.pq#0"
    assert first.recorded_at is not None
    assert result.fps[1].gpu_identity is None
    assert len(result.skipped) == 1


def test_openml_marca_fps_imposible_sin_descartarlo() -> None:
    indexes = FakeIndexes({"GPU": "GPU"}, {"CPU": "CPU"})
    result = parse_openml(
        [
            {
                "GpuName": "GPU",
                "CpuName": "CPU",
                "GameName": "juego",
                "GameResolution": 1080.0,
                "GameSetting": "max",
                "FPS": float(MAX_PLAUSIBLE_FPS) + 1,
            }
        ],
        indexes,
    )
    assert len(result.fps) == 1
    assert result.fps[0].issue is not None
    assert "rango plausible" in result.fps[0].issue


def test_gpucheck_usa_el_promedio_y_no_inventa_maximo() -> None:
    indexes = FakeIndexes({"NVIDIA GeForce RTX 4080": "NVIDIA GeForce RTX 4080"}, {})
    result = parse_gpucheck(
        [
            {
                "Name": "NVIDIA GeForce RTX 4080",
                "Settings": {
                    "ultra": {
                        "Resolution": {
                            "1920x1080": {
                                "Games": [
                                    {
                                        "Game_Name": "Elden Ring",
                                        "Min_FPS": "175",
                                        "Avg_FPS": "194.8",
                                    }
                                ]
                            }
                        }
                    }
                },
            }
        ],
        indexes,
    )
    record = result.fps[0]
    assert record.fps_min == record.fps_max == Decimal("194.80")
    assert record.measurement_type == "estimated"
    assert record.cpu_identity is None
    assert record.quality == "ultra"
    assert record.resolution == "1920x1080"


def test_blender_conserva_backend_y_tipo() -> None:
    indexes = FakeIndexes({"NVIDIA GeForce RTX 4080": "RTX 4080"}, {"AMD Ryzen 7 5800X": "5800X"})
    result = parse_blender(
        [
            ["AMD Ryzen 7 5800X", "CPU", 250.5, 10],
            ["NVIDIA GeForce RTX 4080", "OPTIX", 900.1, 4],
            ["NVIDIA GeForce RTX 4080", "CUDA", 800.2, 3],
            ["Dispositivo raro", "HIP", 100.0, 1],
        ],
        indexes,
    )
    assert [record.benchmark for record in result.scores] == [
        "blender_opendata_cpu",
        "blender_opendata_optix",
        "blender_opendata_cuda",
        "blender_opendata_hip",
    ]
    assert result.scores[0].kind == "cpu"
    assert result.scores[1].kind == "gpu"
    assert result.scores[3].device_identity is None


def test_registros_contradictorios_y_repetidos_se_marcan() -> None:
    base = dict(
        source="fps-openml",
        gpu_identity="GPU",
        cpu_identity="CPU",
        game_name="juego",
        resolution="1920x1080",
        quality="medium",
        measurement_type="measured",
        recorded_at=None,
        raw_gpu="GPU",
        raw_cpu="CPU",
        raw_game="juego",
    )
    records = [
        FpsRecord(source_record_id="a", fps_min=Decimal("60"), fps_max=Decimal("60"), **base),
        FpsRecord(source_record_id="b", fps_min=Decimal("70"), fps_max=Decimal("70"), **base),
        FpsRecord(source_record_id="c", fps_min=Decimal("70"), fps_max=Decimal("70"), **base),
    ]
    notes = _group_suspicious(records)
    assert "contradictorios" in notes["a"]
    assert "contradictorios" in notes["b"]
    assert "contradictorios" in notes["c"]


def test_generacion_derivada_de_nombres() -> None:
    assert _series_gpu("NVIDIA GeForce RTX 4090") == ("RTX", 4000)
    assert _series_gpu("NVIDIA GeForce GTX 1660") == ("GTX", 1600)
    assert _series_gpu("AMD Radeon RX 7900 XT") == ("RX", 7000)
    assert _series_gpu("NVIDIA Quadro RTX 6000") is None
    assert _series_cpu("Intel Core i9-9900K") == ("Intel Core", 9)
    assert _series_cpu("Intel Core i5-14600K") == ("Intel Core", 14)
    assert _series_cpu("AMD Ryzen 7 3800X") == ("Ryzen", 3000)


def test_indices_cubren_chip_de_gpu_y_nombre_de_cpu() -> None:
    indexes = build_identity_indexes(ROOT)
    assert indexes.gpu_identity("ASUS GeForce RTX 4070") is not None
    assert indexes.cpu_identity("AMD Ryzen 7 5800X 8-Core Processor") is not None


def test_lista_de_juegos_sigue_pendiente_de_aprobacion() -> None:
    proposal = load_proposal(ROOT)
    assert proposal["status"] == "propuesta_pendiente_aprobacion"
    assert is_approved(proposal) is False
    assert 30 <= len(proposal["games"]) <= 60
    app_ids = [game["steam_app_id"] for game in proposal["games"]]
    assert len(app_ids) == len(set(app_ids))
    assert all(game["app_id_confirmed"] for game in proposal["games"])


# --- Pruebas reales contra PostgreSQL -------------------------------------


def database_required() -> bool:
    value = os.environ.get("REQUIRE_TEST_DATABASE", "").strip()
    return bool(value) and value.lower() != "false"


@pytest.fixture(scope="module")
def benchmarks() -> dict[str, Any]:
    url = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not url:
        if database_required():
            pytest.fail(
                "falta TEST_DATABASE_URL: REQUIRE_TEST_DATABASE exige las "
                "pruebas PostgreSQL de 1.6"
            )
        pytest.skip("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de 1.6")

    psycopg = pytest.importorskip("psycopg")
    connection = psycopg.connect(url)
    try:
        if connection.info.dbname == "pc_builder":
            pytest.fail(
                "TEST_DATABASE_URL apunta a la base de desarrollo pc_builder; "
                "use una base PostgreSQL de prueba separada"
            )
        with connection.cursor() as cursor:
            cursor.execute("TRUNCATE TABLE data_sources RESTART IDENTITY CASCADE")
        connection.commit()

        load_catalog(connection, ROOT)
        first = load_benchmarks(connection, ROOT)
        second = load_benchmarks(connection, ROOT)
        connection.commit()

        with connection.cursor() as cursor:
            cursor.execute("SELECT code FROM data_sources ORDER BY id")
            sources = [row[0] for row in cursor.fetchall()]
            cursor.execute(
                "SELECT count(*) FROM fps_benchmarks WHERE fps_min > fps_max"
            )
            inverted = int(cursor.fetchone()[0])
            cursor.execute(
                "SELECT DISTINCT measurement_type FROM fps_benchmarks"
            )
            measurement_types = {row[0] for row in cursor.fetchall()}

        yield {
            "connection": connection,
            "first": first,
            "second": second,
            "sources": sources,
            "inverted": inverted,
            "measurement_types": measurement_types,
        }
    finally:
        connection.rollback()
        connection.close()


def test_carga_repetida_no_duplica(benchmarks: dict[str, Any]) -> None:
    assert benchmarks["first"] == benchmarks["second"]
    totals = benchmarks["first"]["totals"]
    assert totals["fps_records"] == 19152
    assert totals["performance_scores"] == 227
    assert totals["gpus_with_data"] == 21
    assert totals["cpus_with_data"] == 19
    assert totals["games_with_data"] == 24


def test_fuentes_registradas_y_sin_aprobar_omitidas(
    benchmarks: dict[str, Any],
) -> None:
    assert benchmarks["sources"] == ["pcpart", "fps-openml", "perf-blender"]
    skipped = {item["id"]: item["reason"] for item in benchmarks["first"]["skipped_sources"]}
    assert "fps-gpucheck" in skipped
    assert "aprobación" in skipped["fps-gpucheck"]


def test_fps_siempre_es_rango_y_origen_medido(benchmarks: dict[str, Any]) -> None:
    assert benchmarks["inverted"] == 0
    assert benchmarks["measurement_types"] == {"measured"}


def test_no_se_cargan_identidades_sin_emparejar(
    benchmarks: dict[str, Any],
) -> None:
    openml = next(
        item
        for item in benchmarks["first"]["sources"]
        if item["id"] == "fps-openml"
    )
    assert openml["unmatched_gpu"]
    assert "NVIDIA GeForce GTX 1060 6 GB GDDR5X" in openml["unmatched_gpu"]
    loaded = openml["fps_loaded"]
    assert loaded + sum(openml["unmatched_gpu"].values()) == openml["records_in_source"]


def test_puntajes_conservan_backend(benchmarks: dict[str, Any]) -> None:
    blender = next(
        item
        for item in benchmarks["first"]["sources"]
        if item["id"] == "perf-blender"
    )
    assert blender["scores_loaded"] == 227
    assert blender["unmatched_devices"]
    connection = benchmarks["connection"]
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT DISTINCT benchmark FROM performance_scores ORDER BY benchmark"
        )
        names = [row[0] for row in cursor.fetchall()]
    assert names == [
        "blender_opendata_cpu",
        "blender_opendata_cuda",
        "blender_opendata_hip",
        "blender_opendata_oneapi",
        "blender_opendata_optix",
    ]


def test_fuente_sin_aprobar_no_se_carga(benchmarks: dict[str, Any]) -> None:
    from pc_builder_data.benchmarks import SourceNotApproved

    with pytest.raises(SourceNotApproved, match="aprobada"):
        load_benchmarks(
            benchmarks["connection"], ROOT, sources=("fps-gpucheck",)
        )


def test_informe_versionado_esta_actualizado(
    benchmarks: dict[str, Any],
) -> None:
    stored = json.loads((ROOT / REPORT_PATH).read_text(encoding="utf-8"))
    assert stored == benchmarks["first"]


def test_juego_crudo_se_renombra_y_une_al_aprobar(
    benchmarks: dict[str, Any],
) -> None:
    from pc_builder_data.benchmarks import GameCache, resolve_game

    connection = benchmarks["connection"]
    cache = GameCache.load(connection)
    first = resolve_game(connection, cache, "fps-openml", "juegoCrudo", {})
    second = resolve_game(
        connection,
        cache,
        "fps-openml",
        "juegoCrudo",
        {("fps-openml", "juegocrudo"): ("Juego Canónico", 999)},
    )
    third = resolve_game(
        connection,
        cache,
        "fps-gpucheck",
        "Otro Nombre",
        {("fps-gpucheck", "otro nombre"): ("Juego Canónico", 999)},
    )
    assert first == second == third
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT name, steam_app_id FROM games WHERE id = %s", (first,)
        )
        assert cursor.fetchone() == ("Juego Canónico", 999)
        cursor.execute("SELECT count(*) FROM games WHERE steam_app_id = 999")
        assert int(cursor.fetchone()[0]) == 1
