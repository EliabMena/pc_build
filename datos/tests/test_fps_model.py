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
    aggregate_direct,
    build_model,
    build_report,
    classify_bottleneck,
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

    assert evaluation["unseen_gpus"]
    assert len(evaluation["unseen_gpus"]) >= 5
    gpu_model = evaluation["gpu_model"]
    assert gpu_model["n"] > 0
    assert 0 <= gpu_model["mape"] < 1
    assert 0 <= gpu_model["within_range"] <= 1
    assert evaluation["cpu_model"]["n"] > 0
    assert 0 <= evaluation["cpu_model"]["mape"] < 1


def test_informe_publicado_esta_actualizado(published: dict[str, Any]) -> None:
    stored_report = json.loads((ROOT / REPORT_PATH).read_text(encoding="utf-8"))
    stored_model = json.loads((ROOT / MODEL_PATH).read_text(encoding="utf-8"))

    assert stored_report == published["report"]
    assert stored_model == model_to_dict(published["first"])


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
