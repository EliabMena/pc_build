"""Modelo de estimación de FPS offline (spec 2.6).

Corre exclusivamente en `datos/`. La API no entrena nada: carga los
parámetros publicados y los datos de `fps_benchmarks` ya cargados por 1.6.

Prioridad para una combinación GPU + CPU + juego + resolución + calidad:

1. Dato directo del dataset (promedio si hay varios registros).
2. Modelo ajustado con los puntajes de rendimiento de 1.6.
3. Extrapolación desde la GPU más similar por puntaje (confianza baja).
4. Sin datos suficientes: no se devuelve ningún FPS.

Reglas:
- Cada estimación lleva rango y confianza; nunca un número inventado.
- El cuello de botella solo se estima cuando hay datos de CPU para el
  juego/resolución/calidad; si faltan, se informa cuál falta.
- El error se mide apartando GPUs completas antes de entrenar.
- El proceso es determinista y se puede repetir cuando llegan datos nuevos.

Uso:
    uv run python -m pc_builder_data.fps_model --database-url "$DATABASE_URL"
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import psycopg
from sklearn.linear_model import LinearRegression

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = Path("modelo_fps.json")
REPORT_PATH = Path("informes") / "2.6-modelo-fps.json"
MODEL_SCHEMA = "2.6"
MODEL_VERSION = "2.6.2"

GPU_SCORE_HINT = "blender_opendata"
CPU_SCORE_BENCHMARK = "blender_opendata_cpu"
# Una celda necesita al menos estas GPUs con puntaje para ajustar un modelo.
MIN_TRAIN_GPUS = 5
# Una celda necesita al menos estas CPUs y GPUs con puntaje para el modelo CPU.
MIN_TRAIN_CPUS = 5
MIN_TRAIN_GPUS_CPU = 3
# Se aparta 1 de cada N GPUs con puntaje para medir el error.
HOLDOUT_EVERY = 5
# Margen de empate y mínimo de mejora para etiquetar el cuello de botella.
BOTTLENECK_TIE_MARGIN = 0.10
BOTTLENECK_FLOOR = 0.05

Cell = tuple[str, str, str]
ExactKey = tuple[int, int, str, str, str]
AnyKey = tuple[int, str, str, str]


@dataclass(frozen=True)
class ScoreInfo:
    """Puntaje de rendimiento de un componente (1.6)."""

    component_id: int
    name: str
    source_record_id: str
    score: float
    benchmark: str


@dataclass(frozen=True)
class FpsObservation:
    """Un registro de FPS de 1.6, ya enlazado con sus componentes."""

    gpu_id: int
    gpu_name: str
    cpu_id: int | None
    cpu_name: str | None
    game: str
    resolution: str
    quality: str
    fps_min: float
    fps_max: float
    measured: bool

    @property
    def point(self) -> float:
        return (self.fps_min + self.fps_max) / 2


@dataclass(frozen=True)
class DirectCell:
    """Resumen de registros directos para una combinación."""

    n: int
    measured_n: int
    cpus: int
    point: float
    fps_min: float
    fps_max: float


@dataclass
class DirectAggregates:
    """Datos directos indexados para consulta."""

    exact: dict[ExactKey, DirectCell] = field(default_factory=dict)
    any_cpu: dict[AnyKey, DirectCell] = field(default_factory=dict)


@dataclass
class CpuCellModel:
    """Ajuste CPU dentro de una celda, con pendientes globales."""

    intercept: float
    gpu_slope: float
    cpu_slope: float
    n: int
    n_gpus: int
    n_cpus: int
    gpu_score_min: float
    gpu_score_max: float
    cpu_score_min: float
    cpu_score_max: float
    top_gpu_score: float
    top_cpu_score: float
    residual_p10: float
    residual_p90: float


@dataclass
class CellModel:
    """Modelo GPU de una celda juego/resolución/calidad."""

    game: str
    resolution: str
    quality: str
    gpu_intercept: float
    gpu_slope: float
    n_gpus: int
    gpu_score_min: float
    gpu_score_max: float
    residual_p10: float
    residual_p90: float
    cpu: CpuCellModel | None = None

    @property
    def key(self) -> Cell:
        return (self.game, self.resolution, self.quality)


@dataclass
class FpsModel:
    """Parámetros publicables más datos de apoyo para estimar."""

    cells: dict[Cell, CellModel]
    gpu_scores: dict[int, ScoreInfo]
    cpu_scores: dict[int, ScoreInfo]
    global_gpu_slope: float
    global_residual_p10: float
    global_residual_p90: float
    direct: DirectAggregates
    totals: dict[str, int]
    evaluation: dict[str, Any] = field(default_factory=dict)
    cpu_residual_p10: float = 1.0
    cpu_residual_p90: float = 1.0
    extrapolation_residual_p10: float = 1.0
    extrapolation_residual_p90: float = 1.0


@dataclass
class FpsEstimate:
    """Resultado de una estimación."""

    status: str
    method: str
    point: float | None
    fps_min: float | None
    fps_max: float | None
    confidence: str | None
    bottleneck: str | None
    bottleneck_note: str
    gains: dict[str, float] | None
    cpu_applied: bool
    message: str
    detail: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "method": self.method,
            "fps": {
                "min": _round(self.fps_min),
                "point": _round(self.point),
                "max": _round(self.fps_max),
            },
            "confidence": self.confidence,
            "bottleneck": self.bottleneck,
            "bottleneck_note": self.bottleneck_note,
            "gains": (
                {key: _round(value) for key, value in self.gains.items()}
                if self.gains is not None
                else None
            ),
            "cpu_applied": self.cpu_applied,
            "message": self.message,
            "detail": self.detail,
        }


def _round(value: float | None, digits: int = 6) -> float | None:
    if value is None:
        return None
    return round(float(value), digits)


def percentile(values: Sequence[float], q: float) -> float:
    """Percentil con interpolación lineal (q en [0, 1])."""

    if not values:
        raise ValueError("percentil de una lista vacía")
    data = sorted(float(value) for value in values)
    if len(data) == 1:
        return data[0]
    position = q * (len(data) - 1)
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return data[lower]
    fraction = position - lower
    return data[lower] + (data[upper] - data[lower]) * fraction


def classify_bottleneck(
    gain_gpu: float,
    gain_cpu: float,
    *,
    margin: float = BOTTLENECK_TIE_MARGIN,
    floor: float = BOTTLENECK_FLOOR,
) -> str:
    """Etiqueta el limitante comparando la mejora al subir cada extremo.

    `gain_*` es la fracción de FPS adicional que se obtendría con el
    componente de mayor puntaje observado en la celda. No se inventan
    umbrales de FPS: el empate es un margen relativo documentado.
    """

    if max(gain_gpu, gain_cpu) < floor:
        return "balanced"
    if gain_cpu > gain_gpu + margin:
        return "cpu"
    if gain_gpu > gain_cpu + margin:
        return "gpu"
    return "balanced"


def aggregate_direct(observations: Iterable[FpsObservation]) -> DirectAggregates:
    """Agrupa los registros directos por combinación exacta y por GPU."""

    exact_points: dict[ExactKey, list[FpsObservation]] = defaultdict(list)
    any_points: dict[AnyKey, list[FpsObservation]] = defaultdict(list)
    for observation in observations:
        cell = (observation.game, observation.resolution, observation.quality)
        any_points[(observation.gpu_id, *cell)].append(observation)
        if observation.cpu_id is not None:
            exact_points[
                (observation.gpu_id, observation.cpu_id, *cell)
            ].append(observation)

    exact = {
        key: _direct_cell(records) for key, records in exact_points.items()
    }
    any_cpu = {
        key: _direct_cell(records) for key, records in any_points.items()
    }
    return DirectAggregates(exact=exact, any_cpu=any_cpu)


def _direct_cell(records: Sequence[FpsObservation]) -> DirectCell:
    return DirectCell(
        n=len(records),
        measured_n=sum(1 for record in records if record.measured),
        cpus=len({record.cpu_id for record in records if record.cpu_id is not None}),
        point=sum(record.point for record in records) / len(records),
        fps_min=min(record.fps_min for record in records),
        fps_max=max(record.fps_max for record in records),
    )


def _ols(rows: Sequence[tuple[float, float]]) -> tuple[float, float, list[float]] | None:
    """Regresión log-log con scikit-learn; devuelve pendiente, intercepto y residuos."""

    if len(rows) < 2:
        return None
    xs = [math.log(x) for x, _ in rows]
    ys = [math.log(y) for _, y in rows]
    mean_x = sum(xs) / len(xs)
    if sum((x - mean_x) ** 2 for x in xs) <= 0:
        return None
    fit = LinearRegression().fit([[x] for x in xs], ys)
    slope = float(fit.coef_[0])
    intercept = float(fit.intercept_)
    residuals = [y - (intercept + slope * x) for x, y in zip(xs, ys)]
    return slope, intercept, residuals


def _gpu_cell_means(
    observations: Iterable[FpsObservation],
) -> dict[tuple[Cell, int], float]:
    grouped: dict[tuple[Cell, int], list[float]] = defaultdict(list)
    for observation in observations:
        cell = (observation.game, observation.resolution, observation.quality)
        grouped[(cell, observation.gpu_id)].append(observation.point)
    return {
        key: sum(values) / len(values) for key, values in grouped.items()
    }


def _fit_cells(
    observations: Sequence[FpsObservation],
    gpu_scores: Mapping[int, ScoreInfo],
    cpu_scores: Mapping[int, ScoreInfo],
    *,
    min_gpus: int = MIN_TRAIN_GPUS,
) -> tuple[dict[Cell, CellModel], float, float, float]:
    """Ajusta el modelo GPU por celda y el modelo CPU con efectos fijos."""

    rows_by_cell: dict[Cell, list[tuple[float, float]]] = defaultdict(list)
    for (cell, gpu_id), mean in _gpu_cell_means(observations).items():
        info = gpu_scores.get(gpu_id)
        if info is None or info.score <= 0:
            continue
        rows_by_cell[cell].append((info.score, mean))

    cells: dict[Cell, CellModel] = {}
    all_residuals: list[float] = []
    slopes: list[tuple[float, int]] = []
    for cell, rows in sorted(rows_by_cell.items()):
        if len(rows) < min_gpus:
            continue
        fit = _ols(rows)
        if fit is None:
            continue
        slope, intercept, residuals = fit
        if slope <= 0:
            continue
        ratios = [math.exp(value) for value in residuals]
        all_residuals.extend(ratios)
        slopes.append((slope, len(rows)))
        cells[cell] = CellModel(
            game=cell[0],
            resolution=cell[1],
            quality=cell[2],
            gpu_intercept=intercept,
            gpu_slope=slope,
            n_gpus=len(rows),
            gpu_score_min=min(score for score, _ in rows),
            gpu_score_max=max(score for score, _ in rows),
            residual_p10=percentile(ratios, 0.10),
            residual_p90=percentile(ratios, 0.90),
        )

    total_weight = sum(weight for _, weight in slopes)
    global_slope = (
        sum(slope * weight for slope, weight in slopes) / total_weight
        if total_weight
        else 0.0
    )
    global_p10 = percentile(all_residuals, 0.10) if all_residuals else 1.0
    global_p90 = percentile(all_residuals, 0.90) if all_residuals else 1.0

    _fit_cpu_models(observations, gpu_scores, cpu_scores, cells)
    return cells, global_slope, global_p10, global_p90


def _fit_cpu_models(
    observations: Sequence[FpsObservation],
    gpu_scores: Mapping[int, ScoreInfo],
    cpu_scores: Mapping[int, ScoreInfo],
    cells: dict[Cell, CellModel],
) -> None:
    """Ajusta log(FPS) = intercepto_celda + bg·log(gpu) + bc·log(cpu).

    Las pendientes se estiman con todos los datos de CPU (efectos fijos por
    celda); cada celda conserva su intercepto y su dispersión. Un juego sin
    datos de CPU no recibe modelo de CPU.
    """

    grouped: dict[tuple[Cell, int, int], list[float]] = defaultdict(list)
    for observation in observations:
        if observation.cpu_id is None:
            continue
        gpu = gpu_scores.get(observation.gpu_id)
        cpu = cpu_scores.get(observation.cpu_id)
        if gpu is None or cpu is None or gpu.score <= 0 or cpu.score <= 0:
            continue
        cell = (observation.game, observation.resolution, observation.quality)
        grouped[(cell, observation.gpu_id, observation.cpu_id)].append(
            observation.point
        )
    if not grouped:
        return

    by_cell: dict[Cell, list[tuple[float, float, float, int, int]]] = defaultdict(list)
    for (cell, gpu_id, cpu_id), values in grouped.items():
        gpu = gpu_scores[gpu_id]
        cpu = cpu_scores[cpu_id]
        by_cell[cell].append(
            (
                math.log(gpu.score),
                math.log(cpu.score),
                math.log(sum(values) / len(values)),
                gpu_id,
                cpu_id,
            )
        )

    usable = {
        cell: rows
        for cell, rows in by_cell.items()
        if len({row[4] for row in rows}) >= MIN_TRAIN_CPUS
        and len({row[3] for row in rows}) >= MIN_TRAIN_GPUS_CPU
    }
    if not usable:
        return

    # Efectos fijos por celda: se resta la media de cada celda.
    centred: list[tuple[float, float, float]] = []
    for rows in usable.values():
        mean_g = sum(row[0] for row in rows) / len(rows)
        mean_c = sum(row[1] for row in rows) / len(rows)
        mean_y = sum(row[2] for row in rows) / len(rows)
        centred.extend(
            (g - mean_g, c - mean_c, y - mean_y) for g, c, y, _, _ in rows
        )

    sgg = sum(g * g for g, _, _ in centred)
    scc = sum(c * c for _, c, _ in centred)
    sgc = sum(g * c for g, c, _ in centred)
    if sgg * scc - sgc * sgc <= 0:
        return
    fit = LinearRegression(fit_intercept=False).fit(
        [[g, c] for g, c, _ in centred],
        [y for _, _, y in centred],
    )
    gpu_slope = float(fit.coef_[0])
    cpu_slope = float(fit.coef_[1])
    if gpu_slope <= 0 or cpu_slope <= 0:
        return

    for cell, rows in usable.items():
        intercept = sum(
            y - gpu_slope * g - cpu_slope * c for g, c, y, _, _ in rows
        ) / len(rows)
        residuals = [
            math.exp(y - (intercept + gpu_slope * g + cpu_slope * c))
            for g, c, y, _, _ in rows
        ]
        model = cells.get(cell)
        if model is None:
            continue
        gpu_values = [math.exp(row[0]) for row in rows]
        cpu_values = [math.exp(row[1]) for row in rows]
        model.cpu = CpuCellModel(
            intercept=intercept,
            gpu_slope=gpu_slope,
            cpu_slope=cpu_slope,
            n=len(rows),
            n_gpus=len({row[3] for row in rows}),
            n_cpus=len({row[4] for row in rows}),
            gpu_score_min=min(gpu_values),
            gpu_score_max=max(gpu_values),
            cpu_score_min=min(cpu_values),
            cpu_score_max=max(cpu_values),
            top_gpu_score=max(gpu_values),
            top_cpu_score=max(cpu_values),
            residual_p10=percentile(residuals, 0.10),
            residual_p90=percentile(residuals, 0.90),
        )


def build_model(
    observations: Sequence[FpsObservation],
    gpu_scores: Mapping[int, ScoreInfo],
    cpu_scores: Mapping[int, ScoreInfo],
    *,
    min_gpus: int = MIN_TRAIN_GPUS,
    evaluate: bool = True,
    holdout_every: int = HOLDOUT_EVERY,
) -> FpsModel:
    """Construye el modelo y, si se pide, mide el error con GPUs no vistas."""

    observations = list(observations)
    gpu_scores = dict(gpu_scores)
    cpu_scores = dict(cpu_scores)
    direct = aggregate_direct(observations)
    totals = _totals(observations, direct, gpu_scores, cpu_scores)
    cells, global_slope, p10, p90 = _fit_cells(
        observations, gpu_scores, cpu_scores, min_gpus=min_gpus
    )
    evaluation = (
        _evaluate(
            observations,
            gpu_scores,
            cpu_scores,
            min_gpus=min_gpus,
            holdout_every=holdout_every,
        )
        if evaluate
        else {}
    )
    model = FpsModel(
        cells=cells,
        gpu_scores=gpu_scores,
        cpu_scores=cpu_scores,
        global_gpu_slope=global_slope,
        global_residual_p10=p10,
        global_residual_p90=p90,
        direct=direct,
        totals=totals,
        evaluation=evaluation,
    )
    _apply_measured_ranges(model)
    return model


def _apply_measured_ranges(model: FpsModel) -> None:
    """Usa el rango medido con GPUs no vistas para las estimaciones.

    Los residuos por celda describen el ajuste, pero el error que importa
    es el de una GPU nueva. El rango publicado se calibra solo con el
    subconjunto de calibración; la cobertura se mide en el subconjunto de
    evaluación, disjunto del anterior. Ninguno de los dos entra al
    entrenamiento.
    """

    evaluation = model.evaluation
    calibration = evaluation.get("calibration", {}) if evaluation else {}
    gpu_metrics = calibration.get("gpu_model", {})
    if gpu_metrics.get("n", 0):
        model.global_residual_p10 = float(gpu_metrics["ratio_p10"])
        model.global_residual_p90 = float(gpu_metrics["ratio_p90"])
    cpu_metrics = calibration.get("cpu_model", {})
    if cpu_metrics.get("n", 0):
        model.cpu_residual_p10 = float(cpu_metrics["ratio_p10"])
        model.cpu_residual_p90 = float(cpu_metrics["ratio_p90"])
    else:
        model.cpu_residual_p10, model.cpu_residual_p90 = _fallback_cpu_residuals(
            model.cells
        )
    extrapolation = calibration.get("extrapolation", {})
    if extrapolation.get("n", 0):
        model.extrapolation_residual_p10 = float(extrapolation["ratio_p10"])
        model.extrapolation_residual_p90 = float(extrapolation["ratio_p90"])


def _totals(
    observations: Sequence[FpsObservation],
    direct: DirectAggregates,
    gpu_scores: Mapping[int, ScoreInfo],
    cpu_scores: Mapping[int, ScoreInfo],
) -> dict[str, int]:
    return {
        "fps_records": len(observations),
        "direct_exact_cells": len(direct.exact),
        "direct_gpu_cells": len(direct.any_cpu),
        "gpus_with_fps": len({record.gpu_id for record in observations}),
        "gpus_with_fps_and_score": len(
            {record.gpu_id for record in observations if record.gpu_id in gpu_scores}
        ),
        "cpus_with_fps": len(
            {record.cpu_id for record in observations if record.cpu_id is not None}
        ),
        "scored_gpus": len(gpu_scores),
        "scored_cpus": len(cpu_scores),
    }


# --- Estimación ------------------------------------------------------------


def estimate(
    model: FpsModel,
    gpu_id: int,
    cpu_id: int | None,
    game: str,
    resolution: str,
    quality: str,
) -> FpsEstimate:
    """Aplica la prioridad del spec 2.6 a una combinación concreta."""

    cell: Cell = (game, resolution, quality)
    gpu_score = model.gpu_scores.get(gpu_id)
    cpu_score = model.cpu_scores.get(cpu_id) if cpu_id is not None else None
    cell_model = model.cells.get(cell)

    if cpu_id is not None:
        exact = model.direct.exact.get(
            (gpu_id, cpu_id, game, resolution, quality)
        )
        if exact is not None:
            return _direct_estimate(
                model,
                exact,
                cell_model,
                gpu_score,
                cpu_score,
                cpu_applied=True,
                note="Dato directo del dataset para GPU, CPU, juego, resolución y calidad.",
            )
        if cell_model is not None and cell_model.cpu is not None:
            if gpu_score is not None and cpu_score is not None:
                result = _cpu_model_estimate(
                    model,
                    cell_model,
                    gpu_score,
                    cpu_score,
                    game,
                    resolution,
                    quality,
                )
                if gpu_score.benchmark.startswith("derived_chipset:"):
                    result.confidence = "baja"
                return result
        any_cpu = model.direct.any_cpu.get((gpu_id, game, resolution, quality))
        if any_cpu is not None:
            return _direct_estimate(
                model,
                any_cpu,
                cell_model,
                gpu_score,
                cpu_score,
                cpu_applied=False,
                note=(
                    "Dato directo de la GPU, pero sin registro para esta CPU: "
                    "el FPS no incluye el efecto de la CPU."
                ),
                forced_confidence="baja",
            )
    else:
        any_cpu = model.direct.any_cpu.get((gpu_id, game, resolution, quality))
        if any_cpu is not None:
            confidence = (
                "alta"
                if any_cpu.measured_n > 0 and any_cpu.cpus <= 1
                else "media"
            )
            return _direct_estimate(
                model,
                any_cpu,
                cell_model,
                gpu_score,
                cpu_score,
                cpu_applied=False,
                note="Dato directo del dataset para GPU, juego, resolución y calidad.",
                forced_confidence=confidence,
            )

    if cell_model is not None and gpu_score is not None:
        result = _gpu_model_estimate(
            model, cell_model, gpu_score, game, resolution, quality
        )
        if gpu_score.benchmark.startswith("derived_chipset:"):
            result.confidence = "baja"
        if cpu_id is not None:
            result.message += (
                " No hay datos de CPU para este juego/resolución/calidad: "
                "el FPS no incluye ajuste por CPU."
            )
        return result

    extrapolated = _extrapolate(model, gpu_id, game, resolution, quality)
    if extrapolated is not None:
        if cpu_id is not None:
            extrapolated.message += (
                " No hay datos de CPU para este juego/resolución/calidad: "
                "el FPS no incluye ajuste por CPU."
            )
        return extrapolated

    reason = "no hay registros directos ni puntaje de GPU para esta combinación"
    if gpu_score is None:
        reason = "la GPU no tiene puntaje de rendimiento y no hay dato directo"
    elif cell_model is None:
        reason = "el juego/resolución/calidad no tiene datos suficientes"
    return FpsEstimate(
        status="insufficient",
        method="insufficient",
        point=None,
        fps_min=None,
        fps_max=None,
        confidence=None,
        bottleneck=None,
        bottleneck_note="Sin datos suficientes para estimar el cuello de botella.",
        gains=None,
        cpu_applied=False,
        message=f"Sin datos suficientes: {reason}.",
        detail={"game": game, "resolution": resolution, "quality": quality},
    )


def _direct_estimate(
    model: FpsModel,
    direct: DirectCell,
    cell_model: CellModel | None,
    gpu_score: ScoreInfo | None,
    cpu_score: ScoreInfo | None,
    *,
    cpu_applied: bool,
    note: str,
    forced_confidence: str | None = None,
) -> FpsEstimate:
    if forced_confidence is not None:
        confidence = forced_confidence
    elif direct.measured_n > 0:
        confidence = "alta"
    else:
        confidence = "media"
    bottleneck, bottleneck_note, gains = _bottleneck(
        cell_model, gpu_score, cpu_score if cpu_applied else None
    )
    return FpsEstimate(
        status="ok",
        method="direct",
        point=direct.point,
        fps_min=direct.fps_min,
        fps_max=direct.fps_max,
        confidence=confidence,
        bottleneck=bottleneck,
        bottleneck_note=bottleneck_note,
        gains=gains,
        cpu_applied=cpu_applied,
        message=note,
        detail={"records": direct.n, "measured_records": direct.measured_n},
    )


def _gpu_model_estimate(
    model: FpsModel,
    cell: CellModel,
    gpu_score: ScoreInfo,
    game: str,
    resolution: str,
    quality: str,
) -> FpsEstimate:
    point = math.exp(
        cell.gpu_intercept + cell.gpu_slope * math.log(gpu_score.score)
    )
    fps_min, fps_max = _range(
        point, model.global_residual_p10, model.global_residual_p90
    )
    confidence = (
        "media"
        if cell.gpu_score_min <= gpu_score.score <= cell.gpu_score_max
        else "baja"
    )
    return FpsEstimate(
        status="ok",
        method="model",
        point=point,
        fps_min=fps_min,
        fps_max=fps_max,
        confidence=confidence,
        bottleneck=None,
        bottleneck_note=(
            "Sin datos de CPU para este juego/resolución/calidad: "
            "no se estima el cuello de botella."
        ),
        gains=None,
        cpu_applied=False,
        message=(
            "Estimación por modelo desde puntajes de rendimiento; "
            "el error se mide con GPUs no vistas."
        ),
        detail={
            "game": game,
            "resolution": resolution,
            "quality": quality,
            "gpu_score": gpu_score.score,
            "training_gpus": cell.n_gpus,
        },
    )


def _cpu_model_estimate(
    model: FpsModel,
    cell: CellModel,
    gpu_score: ScoreInfo,
    cpu_score: ScoreInfo,
    game: str,
    resolution: str,
    quality: str,
) -> FpsEstimate | None:
    cpu_model = cell.cpu
    if cpu_model is None:
        return None
    point = math.exp(
        cpu_model.intercept
        + cpu_model.gpu_slope * math.log(gpu_score.score)
        + cpu_model.cpu_slope * math.log(cpu_score.score)
    )
    fps_min, fps_max = _range(
        point, model.cpu_residual_p10, model.cpu_residual_p90
    )
    inside = (
        cpu_model.gpu_score_min <= gpu_score.score <= cpu_model.gpu_score_max
        and cpu_model.cpu_score_min <= cpu_score.score <= cpu_model.cpu_score_max
    )
    bottleneck, bottleneck_note, gains = _bottleneck(
        cell, gpu_score, cpu_score
    )
    return FpsEstimate(
        status="ok",
        method="model",
        point=point,
        fps_min=fps_min,
        fps_max=fps_max,
        confidence="media" if inside else "baja",
        bottleneck=bottleneck,
        bottleneck_note=bottleneck_note,
        gains=gains,
        cpu_applied=True,
        message=(
            "Estimación por modelo desde puntajes de GPU y CPU; "
            "el error se mide con GPUs no vistas."
        ),
        detail={
            "game": game,
            "resolution": resolution,
            "quality": quality,
            "gpu_score": gpu_score.score,
            "cpu_score": cpu_score.score,
            "training_rows": cpu_model.n,
        },
    )


def _extrapolate(
    model: FpsModel,
    gpu_id: int,
    game: str,
    resolution: str,
    quality: str,
) -> FpsEstimate | None:
    """Extrapola desde la GPU con puntaje más cercano que tenga dato."""

    target = model.gpu_scores.get(gpu_id)
    if target is None or target.score <= 0 or model.global_gpu_slope <= 0:
        return None
    neighbors: list[tuple[float, float, int]] = []
    for (neighbor_id, n_game, n_res, n_quality), direct in model.direct.any_cpu.items():
        if (n_game, n_res, n_quality) != (game, resolution, quality):
            continue
        info = model.gpu_scores.get(neighbor_id)
        if info is None or info.score <= 0:
            continue
        neighbors.append((info.score, direct.point, neighbor_id))
    if not neighbors:
        return None

    neighbor_score, neighbor_fps, neighbor_id = min(
        neighbors,
        key=lambda item: (abs(math.log(target.score / item[0])), item[0], item[2]),
    )
    ratio = target.score / neighbor_score
    point = neighbor_fps * ratio**model.global_gpu_slope
    fps_min, fps_max = _range(
        point,
        model.extrapolation_residual_p10,
        model.extrapolation_residual_p90,
    )
    return FpsEstimate(
        status="ok",
        method="extrapolation",
        point=point,
        fps_min=fps_min,
        fps_max=fps_max,
        confidence="baja",
        bottleneck=None,
        bottleneck_note=(
            "Extrapolación por puntaje: no hay datos de CPU suficientes "
            "para estimar el cuello de botella."
        ),
        gains=None,
        cpu_applied=False,
        message=(
            "Extrapolación desde una GPU similar por puntaje de rendimiento; "
            "confianza baja."
        ),
        detail={
            "neighbor_gpu_id": neighbor_id,
            "neighbor_score": neighbor_score,
            "neighbor_fps": neighbor_fps,
            "gpu_slope": model.global_gpu_slope,
        },
    )


def _range(point: float, p10: float, p90: float) -> tuple[float, float]:
    lower = min(p10, 1.0) * point
    upper = max(p90, 1.0) * point
    return lower, upper


def _bottleneck(
    cell: CellModel | None,
    gpu_score: ScoreInfo | None,
    cpu_score: ScoreInfo | None,
) -> tuple[str | None, str, dict[str, float] | None]:
    if cell is None or cell.cpu is None or gpu_score is None or cpu_score is None:
        return (
            None,
            "Sin datos de CPU para este juego/resolución/calidad: "
            "no se estima el cuello de botella.",
            None,
        )
    model = cell.cpu
    if gpu_score.score <= 0 or cpu_score.score <= 0:
        return None, "Puntaje no utilizable para estimar el cuello de botella.", None
    base = math.exp(
        model.intercept
        + model.gpu_slope * math.log(gpu_score.score)
        + model.cpu_slope * math.log(cpu_score.score)
    )
    top_gpu = math.exp(
        model.intercept
        + model.gpu_slope * math.log(model.top_gpu_score)
        + model.cpu_slope * math.log(cpu_score.score)
    )
    top_cpu = math.exp(
        model.intercept
        + model.gpu_slope * math.log(gpu_score.score)
        + model.cpu_slope * math.log(model.top_cpu_score)
    )
    gains = {
        "gpu": top_gpu / base - 1,
        "cpu": top_cpu / base - 1,
    }
    label = classify_bottleneck(gains["gpu"], gains["cpu"])
    names = {
        "gpu": "Limita la GPU.",
        "cpu": "Limita la CPU.",
        "balanced": "GPU y CPU equilibrados.",
    }
    return label, names[label], gains


# --- Evaluación con GPUs no vistas ----------------------------------------


def _evaluate(
    observations: Sequence[FpsObservation],
    gpu_scores: Mapping[int, ScoreInfo],
    cpu_scores: Mapping[int, ScoreInfo],
    *,
    min_gpus: int,
    holdout_every: int,
) -> dict[str, Any]:
    ids = sorted(
        {record.gpu_id for record in observations if record.gpu_id in gpu_scores}
    )
    if len(ids) < 3:
        return _empty_evaluation(holdout_every)

    unseen = [
        gpu_id
        for index, gpu_id in enumerate(ids)
        if (index + 1) % holdout_every == 0
    ]
    cpu_capable = {
        record.gpu_id
        for record in observations
        if record.cpu_id is not None and record.gpu_id in gpu_scores
    }
    if not cpu_capable.intersection(unseen):
        candidates = [gpu_id for gpu_id in ids if gpu_id in cpu_capable and gpu_id not in unseen]
        if candidates:
            unseen[0] = candidates[0]

    # Dos subconjuntos disjuntos: uno calibra el rango y el otro mide la
    # cobertura. Ambos quedan fuera del entrenamiento.
    calibration = unseen[0::2]
    measured = unseen[1::2]
    unseen_set = set(unseen)

    train = [record for record in observations if record.gpu_id not in unseen_set]
    cells, _slope, p10, p90 = _fit_cells(
        train, gpu_scores, cpu_scores, min_gpus=min_gpus
    )
    train_model = FpsModel(
        cells=cells,
        gpu_scores=dict(gpu_scores),
        cpu_scores=dict(cpu_scores),
        global_gpu_slope=_weighted_slope(cells),
        global_residual_p10=p10,
        global_residual_p90=p90,
        direct=aggregate_direct(train),
        totals={},
    )
    full_direct = aggregate_direct(observations)

    def collect(
        gpu_ids: Sequence[int],
    ) -> tuple[
        list[tuple[float, float, float, float]],
        list[tuple[float, float, float, float]],
        list[tuple[float, float, float, float]],
    ]:
        gpu_pairs: list[tuple[float, float, float, float]] = []
        cpu_pairs: list[tuple[float, float, float, float]] = []
        extrapolation_pairs: list[tuple[float, float, float, float]] = []
        for gpu_id in gpu_ids:
            for (key_id, game, resolution, quality), direct in full_direct.any_cpu.items():
                if key_id != gpu_id:
                    continue
                verified = _verify_gpu_only(
                    train_model, gpu_id, game, resolution, quality, direct
                )
                if verified is None:
                    continue
                actual, point, low, high, method = verified
                target = (
                    extrapolation_pairs if method == "extrapolation" else gpu_pairs
                )
                target.append((actual, point, low, high))
            for (key_id, cpu_id, game, resolution, quality), direct in full_direct.exact.items():
                if key_id != gpu_id:
                    continue
                cpu_score = cpu_scores.get(cpu_id)
                cell = cells.get((game, resolution, quality))
                if cpu_score is None or cell is None or cell.cpu is None:
                    continue
                gpu_score = gpu_scores[gpu_id]
                predicted = _cpu_model_estimate(
                    train_model,
                    cell,
                    gpu_score,
                    cpu_score,
                    game,
                    resolution,
                    quality,
                )
                if predicted is None:
                    continue
                cpu_pairs.append(
                    (direct.point, predicted.point, predicted.fps_min, predicted.fps_max)
                )
        return gpu_pairs, cpu_pairs, extrapolation_pairs

    calib_gpu, calib_cpu, calib_extrapolation = collect(calibration)
    eval_gpu, eval_cpu, eval_extrapolation = collect(measured)

    cpu_p10, cpu_p90 = _fallback_cpu_residuals(cells)
    gpu_factors = _calibration_factors(calib_gpu, p10, p90)
    cpu_factors = _calibration_factors(calib_cpu, cpu_p10, cpu_p90)
    extrapolation_factors = _calibration_factors(
        calib_extrapolation, p10, p90
    )

    return {
        "unseen_gpus": [
            {
                "component_id": gpu_id,
                "name": gpu_scores[gpu_id].name,
                "score": _round(gpu_scores[gpu_id].score),
                "role": (
                    "calibration" if gpu_id in calibration else "evaluation"
                ),
            }
            for gpu_id in unseen
        ],
        "holdout": {
            "every": holdout_every,
            "train_gpus": len({record.gpu_id for record in train}),
            "unseen_count": len(unseen),
            "calibration_count": len(calibration),
            "evaluation_count": len(measured),
            "calibration_gpu_ids": list(calibration),
            "evaluation_gpu_ids": list(measured),
        },
        "calibration": {
            "gpu_model": gpu_factors,
            "cpu_model": cpu_factors,
            "extrapolation": extrapolation_factors,
        },
        "gpu_model": _error_metrics(eval_gpu, gpu_factors),
        "cpu_model": _error_metrics(eval_cpu, cpu_factors),
        "extrapolation": _error_metrics(eval_extrapolation, extrapolation_factors),
        "notes": [
            "Las GPUs de `unseen_gpus` se excluyen por completo del "
            "entrenamiento: no aportan a ninguna celda ni pendiente.",
            "El rango p10-p90 se calibra solo con las GPUs de "
            "`role=calibration`; la cobertura y el MAPE se miden en las GPUs "
            "disjuntas de `role=evaluation`.",
            "La cobertura es fuera de muestra respecto de entrenamiento y "
            "calibración, pero no es una muestra externa: es un holdout del "
            "mismo dataset.",
            "El modelo publicado se reajusta con todas las GPUs después de "
            "medir; la cobertura reportada corresponde al modelo entrenado "
            "sin las GPUs apartadas.",
        ],
    }


def _empty_evaluation(holdout_every: int) -> dict[str, Any]:
    def factors() -> dict[str, Any]:
        return {
            "n": 0,
            "ratio_p10": 1.0,
            "ratio_p90": 1.0,
            "source": "training_residuals",
        }

    return {
        "unseen_gpus": [],
        "holdout": {
            "every": holdout_every,
            "train_gpus": 0,
            "unseen_count": 0,
            "calibration_count": 0,
            "evaluation_count": 0,
            "calibration_gpu_ids": [],
            "evaluation_gpu_ids": [],
        },
        "calibration": {
            "gpu_model": factors(),
            "cpu_model": factors(),
            "extrapolation": factors(),
        },
        "gpu_model": _error_metrics([], factors()),
        "cpu_model": _error_metrics([], factors()),
        "extrapolation": _error_metrics([], factors()),
        "notes": [
            "No se pudieron apartar GPUs: el rango queda con los residuos "
            "de entrenamiento y no se reporta cobertura independiente.",
        ],
    }


def _verify_gpu_only(
    model: FpsModel,
    gpu_id: int,
    game: str,
    resolution: str,
    quality: str,
    direct: DirectCell,
) -> tuple[float, float, float, float, str] | None:
    cell = model.cells.get((game, resolution, quality))
    gpu_score = model.gpu_scores.get(gpu_id)
    if cell is not None and gpu_score is not None:
        result = _gpu_model_estimate(
            model, cell, gpu_score, game, resolution, quality
        )
        return (
            direct.point,
            result.point,
            result.fps_min,
            result.fps_max,
            result.method,
        )
    extrapolated = _extrapolate(model, gpu_id, game, resolution, quality)
    if extrapolated is not None:
        return (
            direct.point,
            extrapolated.point,
            extrapolated.fps_min,
            extrapolated.fps_max,
            extrapolated.method,
        )
    return None


def _fallback_cpu_residuals(
    cells: Mapping[Cell, CellModel],
) -> tuple[float, float]:
    """Residuos CPU de entrenamiento si no hay GPUs de calibración con CPU."""

    lows = [
        cell.cpu.residual_p10
        for cell in cells.values()
        if cell.cpu is not None
    ]
    highs = [
        cell.cpu.residual_p90
        for cell in cells.values()
        if cell.cpu is not None
    ]
    if not lows:
        return 1.0, 1.0
    return percentile(lows, 0.5), percentile(highs, 0.5)


def _calibration_factors(
    pairs: Sequence[tuple[float, float, float, float]],
    fallback_p10: float,
    fallback_p90: float,
) -> dict[str, Any]:
    """Factores de rango p10-p90 a partir de GPUs de calibración."""

    usable = [
        (actual, point)
        for actual, point, _low, _high in pairs
        if actual > 0 and point > 0
    ]
    if not usable:
        return {
            "n": 0,
            "ratio_p10": _round(min(fallback_p10, 1.0), 4),
            "ratio_p90": _round(max(fallback_p90, 1.0), 4),
            "source": "training_residuals",
        }
    ratios = [actual / point for actual, point in usable]
    return {
        "n": len(usable),
        "ratio_p10": _round(min(percentile(ratios, 0.10), 1.0), 4),
        "ratio_p90": _round(max(percentile(ratios, 0.90), 1.0), 4),
        "source": "calibration_gpus",
    }


def _error_metrics(
    pairs: Sequence[tuple[float, float, float, float]],
    factors: Mapping[str, Any],
) -> dict[str, Any]:
    usable = [
        (actual, point)
        for actual, point, _low, _high in pairs
        if actual > 0 and point > 0
    ]
    if not usable:
        return {
            "n": 0,
            "mape": 0.0,
            "median_ape": 0.0,
            "p90_ape": 0.0,
            "within_range": None,
            "coverage_out_of_sample": False,
        }
    apes = [abs(actual - point) / actual for actual, point in usable]
    ratios = [actual / point for actual, point in usable]
    lower_factor = float(factors["ratio_p10"])
    upper_factor = float(factors["ratio_p90"])
    within = sum(
        1
        for actual, point in usable
        if point * lower_factor <= actual <= point * upper_factor
    )
    return {
        "n": len(usable),
        "mape": _round(sum(apes) / len(apes), 4),
        "median_ape": _round(percentile(apes, 0.5), 4),
        "p90_ape": _round(percentile(apes, 0.90), 4),
        "within_range": _round(within / len(usable), 4),
        "coverage_out_of_sample": factors["source"] == "calibration_gpus",
        "observed_ratio_p10": _round(percentile(ratios, 0.10), 4),
        "observed_ratio_p90": _round(percentile(ratios, 0.90), 4),
    }


def _weighted_slope(cells: Mapping[Cell, CellModel]) -> float:
    if not cells:
        return 0.0
    total = sum(cell.n_gpus for cell in cells.values())
    return sum(
        cell.gpu_slope * cell.n_gpus for cell in cells.values()
    ) / total


# --- Publicación -----------------------------------------------------------


def _contract() -> dict[str, Any]:
    """Contrato del artefacto; el cargador está en `api/src/fps` (spec 2.6)."""

    return {
        "consumer": "API Rust",
        "api_loader": (
            "implementado en api/src/fps (spec 2.6); el endpoint de "
            "simulación y su ruta quedan para 2.7"
        ),
        "direct_data": "fps_benchmarks (spec 1.6)",
        "format": "JSON, celdas como lista de objetos",
        "requires": [
            "ruta del archivo configurable por variable de entorno (FPS_MODEL_PATH)",
            "consulta a fps_benchmarks para el dato directo",
            "la web no calcula FPS: solo muestra la respuesta de la API",
        ],
    }


def model_to_dict(model: FpsModel) -> dict[str, Any]:
    """Parámetros publicables; los datos directos viven en la base (1.6)."""

    cells: list[dict[str, Any]] = []
    for cell in sorted(model.cells.values(), key=lambda item: item.key):
        payload: dict[str, Any] = {
            "game": cell.game,
            "resolution": cell.resolution,
            "quality": cell.quality,
            "gpu": {
                "intercept": _round(cell.gpu_intercept),
                "slope": _round(cell.gpu_slope),
                "n": cell.n_gpus,
                "score_min": _round(cell.gpu_score_min),
                "score_max": _round(cell.gpu_score_max),
                "residual_p10": _round(cell.residual_p10),
                "residual_p90": _round(cell.residual_p90),
            },
            "cpu": None,
        }
        if cell.cpu is not None:
            cpu = cell.cpu
            payload["cpu"] = {
                "intercept": _round(cpu.intercept),
                "gpu_slope": _round(cpu.gpu_slope),
                "cpu_slope": _round(cpu.cpu_slope),
                "n": cpu.n,
                "gpus": cpu.n_gpus,
                "cpus": cpu.n_cpus,
                "gpu_score_min": _round(cpu.gpu_score_min),
                "gpu_score_max": _round(cpu.gpu_score_max),
                "cpu_score_min": _round(cpu.cpu_score_min),
                "cpu_score_max": _round(cpu.cpu_score_max),
                "top_gpu_score": _round(cpu.top_gpu_score),
                "top_cpu_score": _round(cpu.top_cpu_score),
                "residual_p10": _round(cpu.residual_p10),
                "residual_p90": _round(cpu.residual_p90),
            }
        cells.append(payload)

    return {
        "schema": MODEL_SCHEMA,
        "version": MODEL_VERSION,
        "contract": _contract(),
        "global": {
            "gpu_slope": _round(model.global_gpu_slope),
            "residual_p10": _round(model.global_residual_p10),
            "residual_p90": _round(model.global_residual_p90),
            "cpu_residual_p10": _round(model.cpu_residual_p10),
            "cpu_residual_p90": _round(model.cpu_residual_p90),
            "extrapolation_residual_p10": _round(
                model.extrapolation_residual_p10
            ),
            "extrapolation_residual_p90": _round(
                model.extrapolation_residual_p90
            ),
            "min_train_gpus": MIN_TRAIN_GPUS,
            "bottleneck": {
                "tie_margin": BOTTLENECK_TIE_MARGIN,
                "floor": BOTTLENECK_FLOOR,
                "labels": ["cpu", "gpu", "balanced"],
            },
        },
        "score_sources": {
            "gpu": sorted(
                {info.benchmark for info in model.gpu_scores.values()}
            ),
            "cpu": [CPU_SCORE_BENCHMARK],
            "note": (
                "Puntajes de Blender Open Data (1.6); son orientativos y "
                "pueden usar backends distintos según el fabricante."
            ),
        },
        "scores": {
            "gpu": [_score_payload(model.gpu_scores[key]) for key in sorted(model.gpu_scores)],
            "cpu": [_score_payload(model.cpu_scores[key]) for key in sorted(model.cpu_scores)],
        },
        "cells": cells,
        "totals": {
            "scored_gpus": len(model.gpu_scores),
            "scored_cpus": len(model.cpu_scores),
            "modeled_cells": len(model.cells),
            "cpu_modeled_cells": sum(
                1 for cell in model.cells.values() if cell.cpu is not None
            ),
        },
        "notes": [
            "Los datos directos no se duplican aquí: la API los consulta en "
            "`fps_benchmarks` (1.6). Este archivo publica los parámetros.",
            "Confianza alta: dato directo medido. Media: dato estimado por la "
            "fuente o modelo dentro del rango entrenado. Baja: extrapolación, "
            "fuera de rango o falta de ajuste por CPU.",
            "Un juego sin datos de CPU no publica modelo de CPU ni cuello de botella.",
            "Se puede estimar una GPU o CPU con puntaje aunque no tenga FPS "
            "propios; la confianza baja si su puntaje cae fuera del rango "
            "entrenado de la celda.",
            "Si un componente tiene más de un backend de Blender, se conserva "
            "el puntaje mayor para no mezclar escalas.",
        ],
    }


def _score_payload(info: ScoreInfo) -> dict[str, Any]:
    return {
        "component_id": info.component_id,
        "name": info.name,
        "source_record_id": info.source_record_id,
        "score": _round(info.score),
        "benchmark": info.benchmark,
    }


def model_from_dict(payload: Mapping[str, Any]) -> FpsModel:
    if payload.get("schema") != MODEL_SCHEMA:
        raise ValueError(f"modelo de FPS con schema distinto: {payload.get('schema')}")
    global_payload = payload.get("global", {})
    cells: dict[Cell, CellModel] = {}
    raw_cells = payload.get("cells", [])
    if isinstance(raw_cells, Mapping):
        raw_cells = list(raw_cells.values())
    for item in raw_cells:
        cpu = item.get("cpu")
        cell = CellModel(
            game=item["game"],
            resolution=item["resolution"],
            quality=item["quality"],
            gpu_intercept=float(item["gpu"]["intercept"]),
            gpu_slope=float(item["gpu"]["slope"]),
            n_gpus=int(item["gpu"]["n"]),
            gpu_score_min=float(item["gpu"]["score_min"]),
            gpu_score_max=float(item["gpu"]["score_max"]),
            residual_p10=float(item["gpu"]["residual_p10"]),
            residual_p90=float(item["gpu"]["residual_p90"]),
            cpu=(
                CpuCellModel(
                    intercept=float(cpu["intercept"]),
                    gpu_slope=float(cpu["gpu_slope"]),
                    cpu_slope=float(cpu["cpu_slope"]),
                    n=int(cpu["n"]),
                    n_gpus=int(cpu["gpus"]),
                    n_cpus=int(cpu["cpus"]),
                    gpu_score_min=float(cpu["gpu_score_min"]),
                    gpu_score_max=float(cpu["gpu_score_max"]),
                    cpu_score_min=float(cpu["cpu_score_min"]),
                    cpu_score_max=float(cpu["cpu_score_max"]),
                    top_gpu_score=float(cpu["top_gpu_score"]),
                    top_cpu_score=float(cpu["top_cpu_score"]),
                    residual_p10=float(cpu["residual_p10"]),
                    residual_p90=float(cpu["residual_p90"]),
                )
                if cpu is not None
                else None
            ),
        )
        cells[cell.key] = cell

    def load_scores(kind: str) -> dict[int, ScoreInfo]:
        result: dict[int, ScoreInfo] = {}
        for item in payload.get("scores", {}).get(kind, []):
            info = ScoreInfo(
                component_id=int(item["component_id"]),
                name=str(item["name"]),
                source_record_id=str(item["source_record_id"]),
                score=float(item["score"]),
                benchmark=str(item["benchmark"]),
            )
            result[info.component_id] = info
        return result

    return FpsModel(
        cells=cells,
        gpu_scores=load_scores("gpu"),
        cpu_scores=load_scores("cpu"),
        global_gpu_slope=float(global_payload.get("gpu_slope", 0.0)),
        global_residual_p10=float(global_payload.get("residual_p10", 1.0)),
        global_residual_p90=float(global_payload.get("residual_p90", 1.0)),
        cpu_residual_p10=float(global_payload.get("cpu_residual_p10", 1.0)),
        cpu_residual_p90=float(global_payload.get("cpu_residual_p90", 1.0)),
        extrapolation_residual_p10=float(
            global_payload.get("extrapolation_residual_p10", 1.0)
        ),
        extrapolation_residual_p90=float(
            global_payload.get("extrapolation_residual_p90", 1.0)
        ),
        direct=DirectAggregates(),
        totals={},
        evaluation={},
    )


def load_model(path: Path) -> FpsModel:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    return model_from_dict(payload)


def build_report(model: FpsModel) -> dict[str, Any]:
    totals = dict(model.totals)
    totals.update(
        {
            "modeled_cells": len(model.cells),
            "cpu_cells": sum(
                1 for cell in model.cells.values() if cell.cpu is not None
            ),
        }
    )
    return {
        "schema": MODEL_SCHEMA,
        "title": "Modelo de estimación de FPS (offline)",
        "method": {
            "priority": [
                "dato directo del dataset (promedio si hay varios)",
                "modelo desde puntajes de rendimiento",
                "extrapolación desde GPU similar por puntaje",
                "sin datos suficientes",
            ],
            "range": (
                "Dato directo: mínimo y máximo observados. Modelo: cociente "
                "real/estimado p10-p90 calibrado con las GPUs de calibración "
                "(no vistas al entrenar). La cobertura se mide en las GPUs de "
                "evaluación, disjuntas de las de calibración y del "
                "entrenamiento. Extrapolación: el mismo criterio sobre las "
                "extrapolaciones medidas."
            ),
            "evaluation": (
                "Holdout por GPU en dos subconjuntos disjuntos: calibración "
                "fija p10-p90 y evaluación mide MAPE y cobertura. Ninguno "
                "entra al entrenamiento. La cobertura no es una muestra "
                "externa: es un holdout del mismo dataset."
            ),
            "model": (
                "Los puntajes de rendimiento de 1.6 son la variable del "
                "modelo. No se usan especificaciones de pieza como sustituto "
                "porque no son comparables entre fabricantes sin inventar "
                "equivalencias."
            ),
            "fitting": (
                "Regresión lineal log-log con scikit-learn "
                "(LinearRegression); el modelo CPU usa la misma regresión "
                "sobre datos centrados por celda (efectos fijos)."
            ),
            "bottleneck": (
                "Compara la mejora de FPS al subir la GPU o la CPU al máximo "
                "puntaje observado en la celda; empate con margen relativo "
                f"{BOTTLENECK_TIE_MARGIN:.2f} y piso {BOTTLENECK_FLOOR:.2f}."
            ),
        },
        "contract": _contract(),
        "totals": totals,
        "evaluation": model.evaluation,
        "artifacts": {"model": str(MODEL_PATH)},
        "notes": [
            "Los puntajes de Blender son orientativos (miden render, no juegos); "
            "el error real se documenta con las GPUs apartadas.",
            "La cobertura reportada no es una muestra independiente externa: "
            "es la cuota de GPUs de evaluación dentro del rango calibrado con "
            "otras GPUs del mismo dataset.",
            "La cobertura fuera de muestra es baja: se publica junto al MAPE y "
            "no se presenta como validación externa.",
            "Ningún FPS se completa a mano: si falta puntaje o dato directo, "
            "la respuesta es 'sin datos suficientes'.",
            "El proceso se re-ejecuta con los datos ya cargados por 1.6.",
            "La API carga el artefacto con el cargador de `api/src/fps` (spec "
            "2.6); el endpoint de simulación y su ruta quedan para 2.7.",
        ],
    }


def _write_json(payload: Mapping[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )


def _gpu_chipsets(root: Path) -> dict[str, str]:
    """Nombre de chip por registro de pcpart (solo lectura del congelado)."""

    path = root / "congelado" / "pcpart" / "data" / "json" / "video-card.json"
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    chipsets: dict[str, str] = {}
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            continue
        chipset = str(row.get("chipset") or "").strip()
        if chipset:
            chipsets[f"video-card#{index}"] = chipset
    return chipsets


def _unambiguous_gpu_chipset(chipset: str, name: str) -> str | None:
    """Identidad estricta de GPU de escritorio; no equipara sufijos de chip."""

    text = " ".join(chipset.upper().split())
    board = " ".join(name.upper().split())
    if re.search(r"\b(LAPTOP|MOBILE|NOTEBOOK|MAX-Q|MAX Q|MOBILITY|M)\b", text):
        return None
    if re.search(r"\b(LAPTOP|MOBILE|NOTEBOOK|MAX-Q|MAX Q|MOBILITY|M)\b", board):
        return None
    if re.search(r"\b(?:RTX|GTX|GT|RX)\s+\d{3,4}M\b|\bARC\s+[AB]\d{3}M\b", board):
        return None
    match = re.search(
        r"\b(?:GEFORCE\s+)?(?:RTX|GTX|GT)\s+\d{3,4}(?:\s+(?:TI|SUPER))?\b"
        r"|\b(?:RADEON\s+)?RX\s+\d{3,4}(?:\s+(?:XT|XTX|GRE))?\b"
        r"|\b(?:INTEL\s+)?ARC\s+[AB]\d{3}\b",
        text,
    )
    if match is None or match.group() != text:
        return None
    token = re.search(r"\b(?:RTX|GTX|GT|RX)\s+\d{3,4}(?:\s+(?:TI|SUPER|XT|XTX|GRE))?\b|\bARC\s+[AB]\d{3}\b", match.group())
    if token is None:
        return None
    # Coincidencia exacta del modelo: RTX 4070 no es RTX 4070 Ti.
    identities = re.findall(
        r"\b(?:RTX|GTX|GT|RX)\s+\d{3,4}(?:\s+(?:TI|SUPER|XT|XTX|GRE))?\b"
        r"|\bARC\s+[AB]\d{3}\b|\b(?:TITAN|QUADRO|RADEON\s+PRO)\b",
        board,
    )
    if identities and (len(identities) != 1 or identities[0] != token.group()):
        return None
    return text


def derive_chipset_gpu_scores(
    scores: Mapping[int, ScoreInfo],
    catalog: Sequence[tuple[int, str, str]],
    chipsets: Mapping[str, str],
) -> dict[int, ScoreInfo]:
    """Propaga un puntaje solo si el chip es inequívoco y sus fuentes concuerdan.

    No genera mediciones; el benchmark derivado conserva el ID y backend origen.
    """

    result = dict(scores)
    groups: dict[str, list[tuple[int, str, str]]] = defaultdict(list)
    for component_id, record_id, name in catalog:
        chip = chipsets.get(record_id)
        identity = _unambiguous_gpu_chipset(chip, name) if chip else None
        if identity:
            groups[identity].append((component_id, record_id, name))
    for rows in groups.values():
        sources = [scores[component_id] for component_id, record_id, _ in rows
                   if component_id in scores
                   and scores[component_id].source_record_id == record_id
                   and scores[component_id].benchmark.startswith(GPU_SCORE_HINT)]
        if not sources or len({(source.score, source.benchmark) for source in sources}) != 1:
            continue
        source = min(sources, key=lambda item: item.component_id)
        source_board = next(name for identifier, _, name in rows if identifier == source.component_id)
        def capacities(value: str) -> set[str]:
            return set(re.findall(r"\b\d+(?:\.\d+)?\s*(?:GB|GIB)\b", value.upper()))

        source_capacity = capacities(source_board) or capacities(source.name)
        for component_id, record_id, name in rows:
            target_capacity = capacities(name)
            if (component_id not in result and math.isfinite(source.score) and source.score > 0
                    and len(source_capacity) <= 1 and len(target_capacity) <= 1
                    and (not target_capacity or source_capacity == target_capacity)):
                result[component_id] = ScoreInfo(
                    component_id=component_id,
                    name=name,
                    source_record_id=record_id,
                    score=source.score,
                    benchmark=f"derived_chipset:{source.component_id}:{source.benchmark}",
                )
    return result


def load_training_data(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
    *,
    expand_gpu_chipsets: bool = False,
) -> tuple[list[FpsObservation], dict[int, ScoreInfo], dict[int, ScoreInfo]]:
    """Lee benchmarks y puntajes ya cargados; no crea ni altera tablas."""

    chipsets = _gpu_chipsets(Path(root))
    with conn.cursor() as cursor:
        cursor.execute(
            "SELECT f.gpu_id, g.name, f.cpu_id, c.name, ga.name, "
            "f.resolution, f.quality, f.fps_min::float8, f.fps_max::float8, "
            "f.measurement_type "
            "FROM fps_benchmarks f "
            "JOIN components g ON g.id = f.gpu_id "
            "LEFT JOIN components c ON c.id = f.cpu_id "
            "JOIN games ga ON ga.id = f.game_id "
            "WHERE NOT f.is_suspicious "
            "ORDER BY f.id"
        )
        observations = [
            FpsObservation(
                gpu_id=int(gpu_id),
                gpu_name=str(gpu_name),
                cpu_id=int(cpu_id) if cpu_id is not None else None,
                cpu_name=str(cpu_name) if cpu_name is not None else None,
                game=str(game),
                resolution=str(resolution),
                quality=str(quality),
                fps_min=float(fps_min),
                fps_max=float(fps_max),
                measured=str(measurement_type) == "measured",
            )
            for (
                gpu_id,
                gpu_name,
                cpu_id,
                cpu_name,
                game,
                resolution,
                quality,
                fps_min,
                fps_max,
                measurement_type,
            ) in cursor.fetchall()
        ]
        cursor.execute(
            "SELECT ps.component_id, c.name, c.source_record_id, "
            "ps.benchmark, ps.score::float8 "
            "FROM performance_scores ps "
            "JOIN components c ON c.id = ps.component_id "
            "ORDER BY ps.component_id, ps.benchmark"
        )
        gpu_scores: dict[int, ScoreInfo] = {}
        cpu_scores: dict[int, ScoreInfo] = {}
        for component_id, name, record_id, benchmark, value in cursor.fetchall():
            info = ScoreInfo(
                component_id=int(component_id),
                name=(
                    chipsets.get(str(record_id or ""))
                    or str(name)
                ),
                source_record_id=str(record_id or ""),
                score=float(value),
                benchmark=str(benchmark),
            )
            if info.benchmark == CPU_SCORE_BENCHMARK:
                current = cpu_scores.get(info.component_id)
                if current is None or info.score > current.score:
                    cpu_scores[info.component_id] = info
            elif GPU_SCORE_HINT in info.benchmark:
                current = gpu_scores.get(info.component_id)
                if current is None or info.score > current.score:
                    gpu_scores[info.component_id] = info
        if expand_gpu_chipsets:
            observed_gpu_ids = {item.gpu_id for item in observations}
            cursor.execute(
                "SELECT c.id, c.source_record_id, c.name FROM components c "
                "JOIN data_sources d ON d.id = c.source_id "
                "WHERE c.category = 'gpu' AND d.code = 'pcpart' ORDER BY c.id"
            )
            gpu_scores = derive_chipset_gpu_scores(
                gpu_scores,
                [(int(identifier), str(record_id or ""), str(name))
                 for identifier, record_id, name in cursor.fetchall()
                 if int(identifier) not in observed_gpu_ids or int(identifier) in gpu_scores],
                chipsets,
            )
    return observations, gpu_scores, cpu_scores


def publish(
    conn: psycopg.Connection,
    root: Path = DEFAULT_ROOT,
    *,
    model_path: Path | None = None,
    report_path: Path | None = None,
    expand_gpu_chipsets: bool = False,
) -> dict[str, Any]:
    root = Path(root)
    observations, gpu_scores, cpu_scores = load_training_data(
        conn, root, expand_gpu_chipsets=expand_gpu_chipsets
    )
    if not observations:
        raise RuntimeError(
            "no hay benchmarks de FPS cargados: ejecute la carga de 1.6 antes"
        )
    model = build_model(observations, gpu_scores, cpu_scores)
    report = build_report(model)
    _write_json(model_to_dict(model), model_path or root / MODEL_PATH)
    _write_json(report, report_path or root / REPORT_PATH)
    return report


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Genera el modelo offline de estimación de FPS (spec 2.6)."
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
        "--model",
        type=Path,
        default=None,
        help="Ruta del modelo publicado (por defecto, datos/modelo_fps.json).",
    )
    parser.add_argument(
        "--report",
        type=Path,
        default=None,
        help="Ruta del informe (por defecto, datos/informes/2.6-modelo-fps.json).",
    )
    parser.add_argument(
        "--expand-gpu-chipsets", action="store_true",
        help="Asocia puntajes a variantes inequívocas del mismo chipset (demo offline).",
    )
    args = parser.parse_args(argv)
    if not args.database_url:
        parser.error("falta --database-url o la variable DATABASE_URL")

    root = args.root.resolve()
    with psycopg.connect(args.database_url) as conn:
        report = publish(
            conn,
            root,
            model_path=args.model,
            report_path=args.report,
            expand_gpu_chipsets=args.expand_gpu_chipsets,
        )

    totals = report["totals"]
    evaluation = report["evaluation"]
    print(
        f"Modelo de FPS: {totals['modeled_cells']} celdas con modelo GPU, "
        f"{totals['cpu_cells']} con CPU, {totals['direct_exact_cells']} "
        f"combinaciones directas. GPUs no vistas: "
        f"{len(evaluation.get('unseen_gpus', []))}, "
        f"MAPE GPU {evaluation.get('gpu_model', {}).get('mape')}, "
        f"MAPE CPU {evaluation.get('cpu_model', {}).get('mape')}."
    )
    print(f"Modelo en {args.model or root / MODEL_PATH}")
    print(f"Informe en {args.report or root / REPORT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
