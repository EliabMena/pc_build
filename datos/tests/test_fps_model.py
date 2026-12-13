"""Pruebas del modelo de estimación de FPS (spec 2.6)."""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
from typing import Any

import pytest

from pc_builder_data.fps_model import (
    MODEL_PATH,
    REPORT_PATH,
    FpsObservation,
    ScoreInfo,
    _ols,
    aggregate_direct,
    build_model,
    build_report,
    classify_bottleneck,
    derive_chipset_gpu_scores,
    estimate,
    load_model,
    load_training_data,
    model_from_dict,
    model_to_dict,
    percentile,
)

ROOT = Path(__file__).resolve().parents[1]
RES = "1920x1080"
QUALITY = "high"
GAME = "Juego"


def score(
    component_id: int,
    value: float,
    benchmark: str = "blender_opendata_optix",
) -> ScoreInfo:
    return ScoreInfo(
        component_id=component_id,
        name=f"Componente {component_id}",
        source_record_id=f"pcpart#{component_id}",
        score=value,
        benchmark=benchmark,
    )


def observation(
    gpu_id: int,
    fps: float,
    *,
    cpu_id: int | None = None,
    game: str = GAME,
    resolution: str = RES,
    quality: str = QUALITY,
    fps_min: float | None = None,
    fps_max: float | None = None,
    measured: bool = True,
) -> FpsObservation:
    low = fps if fps_min is None else fps_min
    high = fps if fps_max is None else fps_max
    return FpsObservation(
        gpu_id=gpu_id,
        gpu_name=f"GPU {gpu_id}",
        cpu_id=cpu_id,
        cpu_name=f"CPU {cpu_id}" if cpu_id is not None else None,
        game=game,
        resolution=resolution,
        quality=quality,
        fps_min=low,
        fps_max=high,
        measured=measured,
    )


def gpu_scores(count: int, *, offset: int = 0) -> dict[int, ScoreInfo]:
    return {
        gpu_id: score(gpu_id, float(gpu_id - offset))
        for gpu_id in range(1 + offset, count + 1 + offset)
    }


# --- Unidades: datos directos, modelo, extrapolación, sin datos -------------


def test_directo_promedia_varios_registros_y_conserva_rango() -> None:
    observations = [
        observation(1, 0, cpu_id=10, fps_min=9, fps_max=9),
        observation(1, 0, cpu_id=10, fps_min=21, fps_max=25),
    ]
    model = build_model(observations, {}, {}, evaluate=False)
    result = estimate(model, 1, 10, GAME, RES, QUALITY)

    assert result.method == "direct"
    assert result.point == pytest.approx(16.0)
    assert result.fps_min == pytest.approx(9.0)
    assert result.fps_max == pytest.approx(25.0)
    assert result.confidence == "alta"
    assert result.fps_min <= result.point <= result.fps_max


def test_dato_estimado_por_la_fuente_baja_la_confianza() -> None:
    model = build_model(
        [observation(1, 60, cpu_id=10, measured=False)], {}, {}, evaluate=False
    )
    result = estimate(model, 1, 10, GAME, RES, QUALITY)

    assert result.method == "direct"
    assert result.confidence == "media"


def test_modelo_recupera_ley_de_potencia_desde_puntajes() -> None:
    observations = [
        observation(gpu_id, 10 * math.sqrt(gpu_id))
        for gpu_id in range(1, 9)
    ]
    scores = gpu_scores(8)
    scores[99] = score(99, 5.0)  # GPU con puntaje pero sin mediciones
    model = build_model(observations, scores, {})

    result = estimate(model, 99, None, GAME, RES, QUALITY)

    assert result.method == "model"
    assert result.point == pytest.approx(10 * math.sqrt(5), rel=1e-6)
    assert result.confidence == "media"
    assert result.fps_min <= result.point <= result.fps_max


def test_modelo_fuera_del_rango_entrenado_baja_la_confianza() -> None:
    observations = [
        observation(gpu_id, 10 * math.sqrt(gpu_id))
        for gpu_id in range(1, 9)
    ]
    scores = gpu_scores(8)
    scores[99] = score(99, 30.0)
    model = build_model(observations, scores, {})

    result = estimate(model, 99, None, GAME, RES, QUALITY)

    assert result.method == "model"
    assert result.confidence == "baja"


def test_extrapolacion_desde_gpu_similar_es_confianza_baja() -> None:
    observations = [
        observation(gpu_id, 5 * math.sqrt(gpu_id)) for gpu_id in range(1, 7)
    ]
    observations += [
        observation(11, 20, game="Otro"),
        observation(12, 28, game="Otro"),
    ]
    scores = gpu_scores(6)
    scores[11] = score(11, 10.0)
    scores[12] = score(12, 20.0)
    scores[99] = score(99, 30.0)
    model = build_model(observations, scores, {})

    result = estimate(model, 99, None, "Otro", RES, QUALITY)

    assert result.method == "extrapolation"
    assert result.confidence == "baja"
    assert result.point == pytest.approx(28 * math.sqrt(30 / 20), rel=1e-6)
    assert result.fps_min <= result.point <= result.fps_max


def test_extrapolacion_registra_el_vecino_elegido() -> None:
    """El detalle debe nombrar al vecino usado, no al último recorrido."""

    observations = [
        observation(gpu_id, 10 * math.sqrt(gpu_id)) for gpu_id in range(1, 7)
    ]
    observations += [
        observation(11, 5.0, game="Otro"),
        observation(12, 12.0, game="Otro"),
        observation(13, 30.0, game="Otro"),
    ]
    scores = gpu_scores(6)
    scores[11] = score(11, 10.0)
    scores[12] = score(12, 20.0)
    scores[13] = score(13, 50.0)
    scores[99] = score(99, 12.0)  # el más cercano por puntaje es la GPU 11
    model = build_model(observations, scores, {})

    result = estimate(model, 99, None, "Otro", RES, QUALITY)

    assert result.method == "extrapolation"
    assert result.detail["neighbor_gpu_id"] == 11
    assert result.detail["neighbor_score"] == pytest.approx(10.0)
    assert result.detail["neighbor_fps"] == pytest.approx(5.0)
    assert result.point == pytest.approx(5 * (12 / 10) ** model.global_gpu_slope)


def test_evaluacion_separa_calibracion_y_evaluacion_sin_fuga() -> None:
    observations = [
        observation(gpu_id, 10 * math.sqrt(gpu_id)) for gpu_id in range(1, 21)
    ]
    model = build_model(observations, gpu_scores(20), {})

    evaluation = model.evaluation
    roles = {
        item["component_id"]: item["role"] for item in evaluation["unseen_gpus"]
    }
    calibration = {gpu_id for gpu_id, role in roles.items() if role == "calibration"}
    measured = {gpu_id for gpu_id, role in roles.items() if role == "evaluation"}

    assert calibration
    assert measured
    assert calibration.isdisjoint(measured)
    assert len(calibration) + len(measured) == evaluation["holdout"]["unseen_count"]
    assert evaluation["holdout"]["calibration_count"] == len(calibration)
    assert evaluation["holdout"]["evaluation_count"] == len(measured)
    assert evaluation["calibration"]["gpu_model"]["n"] > 0
    assert evaluation["calibration"]["gpu_model"]["source"] == "calibration_gpus"
    assert evaluation["gpu_model"]["coverage_out_of_sample"] is True
    assert 0 <= evaluation["gpu_model"]["within_range"] <= 1


def test_mutar_gpu_de_evaluacion_no_cambia_entrenamiento_ni_calibracion() -> None:
    base = [
        observation(gpu_id, 10 * math.sqrt(gpu_id)) for gpu_id in range(1, 21)
    ]
    model = build_model(base, gpu_scores(20), {})
    evaluated = [
        item["component_id"]
        for item in model.evaluation["unseen_gpus"]
        if item["role"] == "evaluation"
    ]
    assert evaluated

    # Si una GPU de evaluación entrara al entrenamiento o a la calibración,
    # su FPS extremo arrastraría la predicción y el MAPE bajaría.
    mutated = [
        observation(item.gpu_id, 1000.0 if item.gpu_id in evaluated else item.point)
        for item in base
    ]
    other = build_model(mutated, gpu_scores(20), {})

    assert model.evaluation["gpu_model"]["mape"] < 0.05
    assert other.evaluation["gpu_model"]["mape"] > 0.9
    assert other.evaluation["calibration"] == model.evaluation["calibration"]
    assert (
        other.evaluation["holdout"]["calibration_gpu_ids"]
        == model.evaluation["holdout"]["calibration_gpu_ids"]
    )
    assert (
        other.evaluation["holdout"]["train_gpus"]
        == model.evaluation["holdout"]["train_gpus"]
    )
    assert set(evaluated).isdisjoint(
        other.evaluation["holdout"]["calibration_gpu_ids"]
    )


def test_sin_datos_suficientes_no_inventa_fps() -> None:
    model = build_model([observation(1, 60)], {}, {}, evaluate=False)

    result = estimate(model, 500, None, "Juego inexistente", RES, QUALITY)

    assert result.status == "insufficient"
    assert result.method == "insufficient"
    assert result.point is None
    assert result.fps_min is None
    assert result.fps_max is None
    assert result.confidence is None
    assert "datos" in result.message.lower()


def test_gpu_sin_puntaje_no_se_extrapola() -> None:
    observations = [observation(gpu_id, 60) for gpu_id in range(1, 7)]
    model = build_model(observations, gpu_scores(6), {}, evaluate=False)

    result = estimate(model, 99, None, GAME, RES, QUALITY)

    assert result.status == "insufficient"


def test_chipset_asocia_variantes_por_id_sin_modificar_puntaje_original() -> None:
    original = ScoreInfo(10, "GeForce RTX 4070", "video-card#0", 700.0, "blender_opendata_optix")
    catalog = [(10, "video-card#0", "GeForce RTX 4070"),
               (20, "video-card#1", "ASUS GeForce RTX 4070"),
               (30, "video-card#2", "MSI GeForce RTX 4070")]
    result = derive_chipset_gpu_scores({10: original}, catalog,
                                        {"video-card#0": "GeForce RTX 4070",
                                         "video-card#1": "GeForce RTX 4070",
                                         "video-card#2": "GeForce RTX 4070"})
    assert result[10] is original
    assert result[20].score == result[30].score == 700.0
    assert result[20].source_record_id == "video-card#1"
    assert result[20].benchmark == "derived_chipset:10:blender_opendata_optix"
    training = {i: score(i, float(i * 150)) for i in range(1, 7)}
    model = build_model([observation(i, float(i * 10)) for i in training],
                        {**result, **training}, {}, evaluate=False)
    predicted = estimate(model, 20, None, GAME, RES, QUALITY)
    assert predicted.status == "ok"
    assert predicted.confidence == "baja"


def test_chipset_rechaza_movil_ambiguo_y_puntajes_en_conflicto() -> None:
    originals = {
        10: ScoreInfo(10, "RTX 4070", "video-card#0", 700, "blender_opendata_optix"),
        11: ScoreInfo(11, "RTX 4070", "video-card#1", 800, "blender_opendata_optix"),
    }
    catalog = [(10, "video-card#0", "RTX 4070"),
               (11, "video-card#1", "RTX 4070"),
               (20, "video-card#2", "ASUS RTX 4070"),
               (21, "video-card#3", "RTX 4070 Laptop GPU"),
               (22, "video-card#4", "RTX 4070 Ti"),
               (23, "video-card#5", "RTX 4070"),
               (24, "video-card#6", "RTX 4070")]
    chipsets = {f"video-card#{i}": "RTX 4070" for i in (0, 1, 2, 3, 4, 5)}
    chipsets["video-card#6"] = "RTX 4070 Laptop GPU"
    result = derive_chipset_gpu_scores(originals, catalog, chipsets)
    assert set(result) == {10, 11}


def test_chipset_sin_conflicto_no_asocia_chip_distinto_ni_id_sin_origen() -> None:
    originals = {10: ScoreInfo(10, "RTX 4070", "video-card#0", 700, "blender_opendata_optix")}
    result = derive_chipset_gpu_scores(originals,
        [(10, "video-card#0", "RTX 4070"), (20, "video-card#1", "RTX 4070 Ti"),
         (30, "video-card#2", "RTX 4070"), (40, "video-card#missing", "RTX 4070")],
        {"video-card#0": "RTX 4070", "video-card#1": "RTX 4070 Ti",
         "video-card#2": "RTX 4070"})
    assert set(result) == {10, 30}


def test_chipset_no_reutiliza_puntaje_con_id_de_registro_inconsistente() -> None:
    original = ScoreInfo(10, "RTX 4070", "video-card#999", 700, "blender_opendata_optix")
    result = derive_chipset_gpu_scores({10: original},
        [(10, "video-card#0", "RTX 4070"), (20, "video-card#1", "RTX 4070")],
        {"video-card#0": "RTX 4070", "video-card#1": "RTX 4070"})
    assert set(result) == {10}


@pytest.mark.parametrize("chipset,board,accepted", [
    ("GeForce RTX 4070", "ASUS Dual 12 GB", True),
    ("Radeon RX 7800 XT", "Sapphire Pulse 16 GB", True),
    ("Intel Arc A770", "ASRock Challenger 16 GB", True),
    ("GeForce GT 1030", "MSI Low Profile 2 GB", True),
    ("GeForce RTX 4070", "ASUS RTX 4070 Ti 12 GB", False),
    ("GeForce RTX 4070", "ASUS RTX 4070 SUPER 12 GB", False),
    ("Radeon RX 7800 XT", "Sapphire RX 7800 16 GB", False),
    ("GeForce RTX 4070", "ASUS RTX 4070 Laptop 12 GB", False),
    ("GeForce RTX 4070 Laptop GPU", "ASUS Dual 12 GB", False),
    ("GeForce RTX 4070", "ASUS Dual 8 GB", False),
    ("GeForce RTX 4070", "ASUS Dual 12/16 GB", False),
    ("GeForce RTX 4070", "ASUS Dual", True),
    ("GeForce RTX 4070", "ASUS Radeon Pro 12 GB", False),
    ("GeForce Titan X", "ASUS Titan X 12 GB", False),
])
def test_chipset_identidad_exacta_sin_modelo_en_nombre(chipset: str, board: str, accepted: bool) -> None:
    capacity = "16 GB" if "7800" in chipset or "A770" in chipset else "2 GB" if "1030" in chipset else "12 GB"
    original = ScoreInfo(10, f"{chipset} {capacity}", "video-card#0", 700, "blender_opendata_optix")
    result = derive_chipset_gpu_scores(
        {10: original},
        [(10, "video-card#0", chipset), (20, "video-card#1", board)],
        {"video-card#0": chipset, "video-card#1": chipset},
    )
    assert (20 in result) is accepted
    if accepted:
        assert result[20].benchmark == "derived_chipset:10:blender_opendata_optix"


def test_chipset_no_asocia_vram_desconocida_con_capacidad_declarada() -> None:
    original = ScoreInfo(10, "RTX 4070", "video-card#0", 700, "blender_opendata_optix")
    result = derive_chipset_gpu_scores(
        {10: original},
        [(10, "video-card#0", "RTX 4070"), (20, "video-card#1", "ASUS Dual 8 GB")],
        {"video-card#0": "RTX 4070", "video-card#1": "RTX 4070"},
    )
    assert set(result) == {10}


@pytest.mark.parametrize("chipset,board", [
    ("RTX 4070", "ASUS RTX 4070M 12 GB"),
    ("RTX 4070", "ASUS RTX 4070 M 12 GB"),
    ("RTX 4070M", "ASUS RTX 4070 12 GB"),
    ("RTX 4070 M", "ASUS RTX 4070 12 GB"),
    ("RTX 4070 SUPER", "ASUS RTX 4070 SUPER M 12 GB"),
])
def test_chipset_no_deriva_puntaje_de_variantes_moviles(chipset: str, board: str) -> None:
    original = ScoreInfo(10, "RTX 4070 12 GB", "video-card#0", 700, "blender_opendata_optix")
    result = derive_chipset_gpu_scores(
        {10: original},
        [(10, "video-card#0", "RTX 4070 12 GB"), (20, "video-card#1", board)],
        {"video-card#0": "RTX 4070", "video-card#1": chipset},
    )
    assert set(result) == {10}


@pytest.mark.parametrize("chipset,board", [
    ("RTX 4070 SUPER", "ASUS RTX 4070 SUPER 12 GB"),
    ("Radeon RX 7800 XT", "Sapphire Radeon RX 7800 XT 12 GB"),
    ("Intel Arc A770", "ASRock Intel Arc A770 12 GB"),
])
def test_chipset_conserva_variantes_de_escritorio_y_marcas(chipset: str, board: str) -> None:
    original = ScoreInfo(10, f"{chipset} 12 GB", "video-card#0", 700, "blender_opendata_optix")
    result = derive_chipset_gpu_scores(
        {10: original},
        [(10, "video-card#0", f"{chipset} 12 GB"), (20, "video-card#1", board)],
        {"video-card#0": chipset, "video-card#1": chipset},
    )
    assert result[20].score == 700


def test_cuello_de_botella_sale_del_modelo_con_cpu() -> None:
    observations = []
    for gpu_id in range(1, 7):
        for cpu_id in range(1, 7):
            fps = 3 * (gpu_id**0.2) * (cpu_id**0.6)
            observations.append(observation(gpu_id, fps, cpu_id=cpu_id))
    scores = gpu_scores(6)
    cpu_scores = {
        cpu_id: score(cpu_id, float(cpu_id), "blender_opendata_cpu")
        for cpu_id in range(1, 7)
    }
    model = build_model(observations, scores, cpu_scores)

    result = estimate(model, 1, 1, GAME, RES, QUALITY)

    assert result.method == "direct"
    assert result.bottleneck in {"cpu", "gpu", "balanced"}
    assert result.bottleneck == "cpu"
    assert result.gains is not None
    assert result.gains["cpu"] > result.gains["gpu"]


def test_cuello_de_botella_sin_datos_de_cpu_es_desconocido() -> None:
    model = build_model([observation(1, 60)], {}, {}, evaluate=False)
    result = estimate(model, 1, None, GAME, RES, QUALITY)

    assert result.bottleneck is None
    assert "CPU" in result.bottleneck_note


def test_classify_bottleneck() -> None:
    assert classify_bottleneck(1.0, 2.0) == "cpu"
    assert classify_bottleneck(2.0, 1.0) == "gpu"
    assert classify_bottleneck(1.0, 1.05) == "balanced"
    assert classify_bottleneck(0.01, 0.02) == "balanced"


def test_percentil_interpola() -> None:
    assert percentile([1, 2, 3, 4], 0.5) == pytest.approx(2.5)
    assert percentile([7], 0.1) == 7


def test_regresion_log_log_coincide_con_scikit_learn() -> None:
    from sklearn.linear_model import LinearRegression

    rows = [(1.0, 3.0), (2.0, 4.0), (4.0, 9.0), (8.0, 15.0), (16.0, 22.0)]
    slope, intercept, residuals = _ols(rows)

    reference = LinearRegression().fit(
        [[math.log(x)] for x, _ in rows],
        [math.log(y) for _, y in rows],
    )
    assert slope == pytest.approx(float(reference.coef_[0]), rel=1e-12)
    assert intercept == pytest.approx(float(reference.intercept_), rel=1e-12)
    assert residuals == pytest.approx(
        [
            math.log(y) - (intercept + slope * math.log(x))
            for x, y in rows
        ],
        rel=1e-12,
        abs=1e-12,
    )


def test_modelo_cpu_recupera_las_pendientes_ajustadas() -> None:
    observations = []
    for gpu_id in range(1, 7):
        for cpu_id in range(1, 7):
            fps = 3 * (gpu_id**0.2) * (cpu_id**0.6)
            observations.append(observation(gpu_id, fps, cpu_id=cpu_id))
    cpu_scores = {
        cpu_id: score(cpu_id, float(cpu_id), "blender_opendata_cpu")
        for cpu_id in range(1, 7)
    }

    model = build_model(observations, gpu_scores(6), cpu_scores)

    cpu_model = model.cells[(GAME, RES, QUALITY)].cpu
    assert cpu_model is not None
    assert cpu_model.gpu_slope == pytest.approx(0.2, abs=1e-9)
    assert cpu_model.cpu_slope == pytest.approx(0.6, abs=1e-9)


def test_agregado_directo_no_mezcla_cpu_distinta() -> None:
    direct = aggregate_direct(
        [
            observation(1, 60, cpu_id=10),
            observation(1, 90, cpu_id=11),
            observation(1, 70, cpu_id=None),
        ]
    )

    assert direct.exact[(1, 10, GAME, RES, QUALITY)].point == pytest.approx(60)
    assert direct.exact[(1, 11, GAME, RES, QUALITY)].point == pytest.approx(90)
    any_cpu = direct.any_cpu[(1, GAME, RES, QUALITY)]
    assert any_cpu.point == pytest.approx(220 / 3)
    assert any_cpu.fps_min == pytest.approx(60)
    assert any_cpu.fps_max == pytest.approx(90)


def test_serializacion_es_reproducible_y_sin_datos_directos() -> None:
    observations = [
        observation(gpu_id, 10 * math.sqrt(gpu_id)) for gpu_id in range(1, 9)
    ]
    scores = gpu_scores(8)
    scores[99] = score(99, 5.0)
    first = build_model(observations, scores, {})
    second = build_model(list(reversed(observations)), scores, {})

    assert model_to_dict(first) == model_to_dict(second)
    payload = json.dumps(model_to_dict(first), sort_keys=True)
    assert "any_cpu" not in payload
    assert "exact" not in payload

    restored = model_from_dict(model_to_dict(first))
    original = estimate(first, 99, None, GAME, RES, QUALITY)
    loaded = estimate(restored, 99, None, GAME, RES, QUALITY)
    assert loaded.status == original.status
    assert loaded.point == pytest.approx(original.point, rel=1e-6)


def test_estimacion_serializa_sin_nulos_en_ok() -> None:
    model = build_model([observation(1, 60)], {}, {}, evaluate=False)
    payload = estimate(model, 1, None, GAME, RES, QUALITY).to_dict()

    assert payload["status"] == "ok"
    assert payload["fps"]["min"] <= payload["fps"]["point"] <= payload["fps"]["max"]
    assert payload["confidence"] in {"alta", "media", "baja"}
    assert payload["message"]


# --- Pruebas reales contra PostgreSQL -------------------------------------


def database_required() -> bool:
    value = os.environ.get("REQUIRE_TEST_DATABASE", "").strip()
    return bool(value) and value.lower() != "false"


@pytest.fixture(scope="module")
def published() -> dict[str, Any]:
    url = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not url:
        if database_required():
            pytest.fail(
                "falta TEST_DATABASE_URL: REQUIRE_TEST_DATABASE exige las "
                "pruebas PostgreSQL de 2.6"
            )
        pytest.skip("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de 2.6")

    psycopg = pytest.importorskip("psycopg")
    from pc_builder_data.benchmarks import load_benchmarks
    from pc_builder_data.carga import load_catalog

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
        load_benchmarks(connection, ROOT)
        connection.commit()

        observations, gpu_scores, cpu_scores = load_training_data(connection)
        first = build_model(observations, gpu_scores, cpu_scores)
        second = build_model(observations, gpu_scores, cpu_scores)
        report = build_report(first)

        yield {
            "connection": connection,
            "observations": observations,
            "gpu_scores": gpu_scores,
            "cpu_scores": cpu_scores,
            "first": first,
            "second": second,
            "report": report,
        }
    finally:
        connection.rollback()
        connection.close()


def test_proceso_reproducible(published: dict[str, Any]) -> None:
    assert model_to_dict(published["first"]) == model_to_dict(published["second"])


def test_cobertura_real_del_modelo(published: dict[str, Any]) -> None:
    report = published["report"]

    assert report["totals"]["fps_records"] == 116845
    assert report["totals"]["modeled_cells"] > 1000
    assert report["totals"]["gpus_with_fps_and_score"] == 39
    assert report["totals"]["scored_gpus"] == 83
    assert report["totals"]["cpu_cells"] > 0


def test_error_medido_con_gpus_no_vistas(published: dict[str, Any]) -> None:
    evaluation = published["report"]["evaluation"]
    holdout = evaluation["holdout"]

    assert evaluation["unseen_gpus"]
    assert len(evaluation["unseen_gpus"]) >= 5
    assert holdout["calibration_count"] > 0
    assert holdout["evaluation_count"] > 0
    assert holdout["calibration_gpu_ids"]
    assert holdout["evaluation_gpu_ids"]
    assert set(holdout["calibration_gpu_ids"]).isdisjoint(
        holdout["evaluation_gpu_ids"]
    )
    gpu_model = evaluation["gpu_model"]
    assert gpu_model["n"] > 0
    assert 0 <= gpu_model["mape"] < 1
    assert gpu_model["coverage_out_of_sample"] is True
    assert 0 <= gpu_model["within_range"] <= 1
    calibration = evaluation["calibration"]["gpu_model"]
    assert calibration["source"] == "calibration_gpus"
    assert calibration["n"] > 0
    assert evaluation["cpu_model"]["n"] > 0
    assert 0 <= evaluation["cpu_model"]["mape"] < 1
    assert evaluation["cpu_model"]["coverage_out_of_sample"] is True


def test_informe_publicado_esta_actualizado(published: dict[str, Any]) -> None:
    stored_report = json.loads((ROOT / REPORT_PATH).read_text(encoding="utf-8"))
    stored_model = json.loads((ROOT / MODEL_PATH).read_text(encoding="utf-8"))

    assert stored_report == published["report"]
    assert stored_model == model_to_dict(published["first"])


def test_artefacto_publicado_es_consumible_por_la_api(
    published: dict[str, Any],
) -> None:
    payload = json.loads((ROOT / MODEL_PATH).read_text(encoding="utf-8"))

    assert payload["schema"] == "2.6"
    assert payload["version"]
    assert isinstance(payload["cells"], list) and payload["cells"]
    assert payload["totals"]["modeled_cells"] == len(payload["cells"])

    for cell in payload["cells"]:
        assert {"game", "resolution", "quality", "gpu", "cpu"} <= cell.keys()
        assert cell["game"] and cell["resolution"] and cell["quality"]
        gpu = cell["gpu"]
        assert gpu["slope"] > 0
        assert gpu["score_min"] <= gpu["score_max"]
        assert 0 < gpu["residual_p10"] <= 1 <= gpu["residual_p90"]
        assert all(math.isfinite(float(value)) for value in gpu.values())
        if cell["cpu"] is not None:
            cpu = cell["cpu"]
            assert cpu["gpu_slope"] > 0 and cpu["cpu_slope"] > 0
            assert cpu["gpu_score_min"] <= cpu["gpu_score_max"]
            assert cpu["cpu_score_min"] <= cpu["cpu_score_max"]
            assert 0 < cpu["residual_p10"] <= 1 <= cpu["residual_p90"]
            assert all(math.isfinite(float(value)) for value in cpu.values())

    global_payload = payload["global"]
    assert 0 < global_payload["residual_p10"] <= 1 <= global_payload["residual_p90"]
    assert 0 < global_payload["cpu_residual_p10"] <= 1 <= global_payload["cpu_residual_p90"]
    assert (
        0
        < global_payload["extrapolation_residual_p10"]
        <= 1
        <= global_payload["extrapolation_residual_p90"]
    )
    assert global_payload["gpu_slope"] > 0

    for kind in ("gpu", "cpu"):
        entries = payload["scores"][kind]
        assert entries
        for entry in entries:
            assert {"component_id", "name", "score", "benchmark"} <= entry.keys()
            assert float(entry["score"]) > 0

    assert "any_cpu" not in json.dumps(payload)
    loader = payload["contract"]["api_loader"]
    assert "implementado" in loader
    assert "api/src/fps" in loader
    assert "2.7" in loader


def test_dato_directo_tiene_prioridad(published: dict[str, Any]) -> None:
    model = published["first"]
    connection = published["connection"]
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT f.gpu_id, f.cpu_id, ga.name, f.resolution, f.quality, "
            "avg((f.fps_min + f.fps_max) / 2)::float8 "
            "FROM fps_benchmarks f JOIN games ga ON ga.id = f.game_id "
            "WHERE NOT f.is_suspicious AND f.cpu_id IS NOT NULL "
            "GROUP BY 1, 2, 3, 4, 5 ORDER BY count(*) DESC LIMIT 1"
        )
        gpu_id, cpu_id, game, resolution, quality, expected = cursor.fetchone()
    expected = float(expected)

    result = estimate(model, int(gpu_id), int(cpu_id), game, resolution, quality)

    assert result.method == "direct"
    assert result.point == pytest.approx(expected, rel=1e-6)
    assert result.fps_min <= expected <= result.fps_max


def test_gpu_con_puntaje_sin_dato_directo_usa_modelo(
    published: dict[str, Any],
) -> None:
    model = published["first"]
    connection = published["connection"]
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT s.component_id, s.score, c.name FROM performance_scores s "
            "JOIN components c ON c.id = s.component_id "
            "WHERE c.category = 'gpu' AND s.benchmark <> 'blender_opendata_cpu' "
            "AND NOT EXISTS (SELECT 1 FROM fps_benchmarks f WHERE f.gpu_id = s.component_id) "
            "ORDER BY s.score DESC LIMIT 1"
        )
        gpu_id, score_value, _name = cursor.fetchone()
        cursor.execute(
            "SELECT ga.name, f.resolution, f.quality FROM fps_benchmarks f "
            "JOIN games ga ON ga.id = f.game_id LIMIT 1"
        )
        game, resolution, quality = cursor.fetchone()

    result = estimate(model, int(gpu_id), None, game, resolution, quality)

    assert result.method in {"model", "insufficient"}
    if result.status == "ok":
        assert result.point is not None
        assert result.confidence in {"media", "baja"}
        assert result.fps_min <= result.point <= result.fps_max


def test_juego_inexistente_es_sin_datos(published: dict[str, Any]) -> None:
    model = published["first"]
    result = estimate(model, 1, None, "Juego que no existe", RES, QUALITY)

    assert result.status == "insufficient"
    assert result.point is None


def test_publicacion_escribe_artefactos(
    published: dict[str, Any], tmp_path: Path
) -> None:
    from pc_builder_data import fps_model

    observations, gpu_scores, cpu_scores = load_training_data(
        published["connection"]
    )
    model = build_model(observations, gpu_scores, cpu_scores)
    report = build_report(model)

    model_path = tmp_path / "modelo.json"
    report_path = tmp_path / "informe.json"
    fps_model._write_json(model_to_dict(model), model_path)
    fps_model._write_json(report, report_path)

    assert load_model(model_path).cells.keys() == model.cells.keys()
    assert json.loads(report_path.read_text(encoding="utf-8")) == report
