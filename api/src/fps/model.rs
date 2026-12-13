//! Tipos del artefacto de FPS (spec 2.6).
//!
//! Las estructuras reflejan el JSON publicado por `datos/`. La API solo lee y
//! valida: no entrena ni recalcula parámetros.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::{FpsModelError, SUPPORTED_SCHEMA, SUPPORTED_VERSION};

/// Calidad gráfica de una celda.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    /// Calidad baja.
    Low,
    /// Calidad media.
    Medium,
    /// Calidad alta.
    High,
    /// Calidad ultra.
    Ultra,
}

impl Quality {
    /// Código estable usado por el artefacto y las consultas.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Ultra => "ultra",
        }
    }
}

/// Parámetros de la regresión de GPU para una celda.
#[derive(Debug, Clone, Deserialize)]
pub struct GpuParameters {
    /// Intercepto de la regresión en escala logarítmica.
    pub intercept: f64,
    /// Muestras usadas para ajustar la celda.
    pub n: u32,
    /// Percentil 10 del residual multiplicativo.
    pub residual_p10: f64,
    /// Percentil 90 del residual multiplicativo.
    pub residual_p90: f64,
    /// Puntaje mínimo de GPU dentro del rango entrenado.
    pub score_min: f64,
    /// Puntaje máximo de GPU dentro del rango entrenado.
    pub score_max: f64,
    /// Pendiente de la regresión.
    pub slope: f64,
}

/// Parámetros de la corrección por CPU para una celda.
#[derive(Debug, Clone, Deserialize)]
pub struct CpuParameters {
    /// Puntaje máximo de CPU dentro del rango entrenado.
    pub cpu_score_max: f64,
    /// Puntaje mínimo de CPU dentro del rango entrenado.
    pub cpu_score_min: f64,
    /// Pendiente de la corrección por CPU.
    pub cpu_slope: f64,
    /// Cantidad de CPU usadas en la celda.
    pub cpus: u32,
    /// Puntaje máximo de GPU dentro del rango entrenado.
    pub gpu_score_max: f64,
    /// Puntaje mínimo de GPU dentro del rango entrenado.
    pub gpu_score_min: f64,
    /// Pendiente de la interacción con GPU.
    pub gpu_slope: f64,
    /// Cantidad de GPU usadas en la celda.
    pub gpus: u32,
    /// Intercepto de la corrección.
    pub intercept: f64,
    /// Muestras usadas para ajustar la corrección.
    pub n: u32,
    /// Percentil 10 del residual multiplicativo.
    pub residual_p10: f64,
    /// Percentil 90 del residual multiplicativo.
    pub residual_p90: f64,
    /// Puntaje de CPU de referencia de la celda.
    pub top_cpu_score: f64,
    /// Puntaje de GPU de referencia de la celda.
    pub top_gpu_score: f64,
}

/// Celda de estimación para juego, resolución y calidad.
#[derive(Debug, Clone, Deserialize)]
pub struct Cell {
    /// Nombre del juego.
    pub game: String,
    /// Resolución en formato `ANCHOxALTO`.
    pub resolution: String,
    /// Calidad gráfica.
    pub quality: Quality,
    /// Parámetros de GPU.
    pub gpu: GpuParameters,
    /// Parámetros de CPU; ausente si el juego no tiene datos de CPU.
    pub cpu: Option<CpuParameters>,
}

/// Totales declarados por el artefacto.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Totals {
    /// Celdas con corrección por CPU.
    pub cpu_modeled_cells: usize,
    /// Celdas publicadas.
    pub modeled_cells: usize,
    /// CPU con puntaje.
    pub scored_cpus: usize,
    /// GPU con puntaje.
    pub scored_gpus: usize,
}

/// Rango de cuello de botella usado por el modelo.
#[derive(Debug, Clone, Deserialize)]
pub struct Bottleneck {
    /// Margen mínimo para considerar un componente limitante.
    pub floor: f64,
    /// Etiquetas posibles del resultado.
    pub labels: Vec<BottleneckLabel>,
    /// Margen de empate entre CPU y GPU.
    pub tie_margin: f64,
}

/// Etiqueta del cuello de botella.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum BottleneckLabel {
    /// La CPU limita.
    Cpu,
    /// La GPU limita.
    Gpu,
    /// Ambos están equilibrados.
    Balanced,
}

/// Parámetros globales del modelo.
#[derive(Debug, Clone, Deserialize)]
pub struct Global {
    /// Rango y etiquetas del cuello de botella.
    pub bottleneck: Bottleneck,
    /// Percentil 10 del residual de CPU.
    pub cpu_residual_p10: f64,
    /// Percentil 90 del residual de CPU.
    pub cpu_residual_p90: f64,
    /// Percentil 10 del residual de extrapolación.
    pub extrapolation_residual_p10: f64,
    /// Percentil 90 del residual de extrapolación.
    pub extrapolation_residual_p90: f64,
    /// Pendiente global de GPU.
    pub gpu_slope: f64,
    /// Mínimo de GPU para entrenar una celda.
    pub min_train_gpus: u32,
    /// Percentil 10 del residual dentro del rango.
    pub residual_p10: f64,
    /// Percentil 90 del residual dentro del rango.
    pub residual_p90: f64,
}

/// Puntaje de un componente para un benchmark.
#[derive(Debug, Clone, Deserialize)]
pub struct Score {
    /// Benchmark que produjo el puntaje.
    pub benchmark: String,
    /// Identificador del componente en el catálogo.
    pub component_id: i64,
    /// Nombre del componente.
    pub name: String,
    /// Puntaje; mayor es mejor.
    pub score: f64,
    /// Identificador del registro en el dataset de origen.
    pub source_record_id: String,
}

/// Puntajes por categoría.
#[derive(Debug, Clone, Deserialize)]
pub struct Scores {
    /// Puntajes de CPU.
    pub cpu: Vec<Score>,
    /// Puntajes de GPU.
    pub gpu: Vec<Score>,
}

/// Benchmarks aceptados por categoría.
#[derive(Debug, Clone, Deserialize)]
pub struct ScoreSources {
    /// Benchmarks de CPU.
    pub cpu: Vec<String>,
    /// Benchmarks de GPU.
    pub gpu: Vec<String>,
}

/// Artefacto completo tal como se publica en `datos/modelo_fps.json`.
#[derive(Debug, Deserialize)]
pub(crate) struct Artifact {
    pub schema: String,
    pub version: String,
    pub totals: Totals,
    pub global: Global,
    pub cells: Vec<Cell>,
    pub scores: Scores,
    pub score_sources: ScoreSources,
}

/// Clave única de una celda.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct CellKey {
    game: String,
    resolution: String,
    quality: Quality,
}

impl CellKey {
    fn from_cell(cell: &Cell) -> Self {
        Self {
            game: cell.game.clone(),
            resolution: cell.resolution.clone(),
            quality: cell.quality,
        }
    }
}

/// Modelo de estimación cargado y validado.
#[derive(Debug)]
pub struct FpsModel {
    schema: String,
    version: String,
    totals: Totals,
    global: Global,
    cells: Vec<Cell>,
    by_key: HashMap<CellKey, usize>,
    gpu_scores: Vec<Score>,
    cpu_scores: Vec<Score>,
    gpu_score_by_id: HashMap<i64, (f64, bool)>,
    cpu_score_by_id: HashMap<i64, (f64, bool)>,
}

impl FpsModel {
    /// Valida el artefacto y construye el modelo.
    pub(crate) fn from_artifact(artifact: Artifact) -> Result<Self, FpsModelError> {
        let Artifact {
            schema,
            version,
            totals,
            global,
            cells,
            scores,
            score_sources,
        } = artifact;

        if schema != SUPPORTED_SCHEMA {
            return Err(FpsModelError::UnsupportedSchema { found: schema });
        }
        if version != SUPPORTED_VERSION {
            return Err(FpsModelError::UnsupportedVersion { found: version });
        }
        if cells.is_empty() {
            return Err(FpsModelError::EmptyCells);
        }

        let mut by_key = HashMap::with_capacity(cells.len());
        for (index, cell) in cells.iter().enumerate() {
            validate_cell(cell)?;
            let key = CellKey::from_cell(cell);
            if by_key.insert(key.clone(), index).is_some() {
                return Err(FpsModelError::DuplicateCell {
                    game: key.game,
                    resolution: key.resolution,
                    quality: key.quality.as_str().to_owned(),
                });
            }
        }

        validate_score_sources("cpu", &score_sources.cpu)?;
        validate_score_sources("gpu", &score_sources.gpu)?;
        let gpu_score_by_id = index_scores("gpu", &scores.gpu, &score_sources.gpu)?;
        let cpu_score_by_id = index_scores("cpu", &scores.cpu, &score_sources.cpu)?;

        let cpu_modeled_cells = cells.iter().filter(|cell| cell.cpu.is_some()).count();
        validate_total("modeled_cells", totals.modeled_cells, cells.len())?;
        validate_total(
            "cpu_modeled_cells",
            totals.cpu_modeled_cells,
            cpu_modeled_cells,
        )?;
        validate_total("scored_gpus", totals.scored_gpus, scores.gpu.len())?;
        validate_total("scored_cpus", totals.scored_cpus, scores.cpu.len())?;

        validate_global(&global)?;

        Ok(Self {
            schema,
            version,
            totals,
            global,
            cells,
            by_key,
            gpu_scores: scores.gpu,
            cpu_scores: scores.cpu,
            gpu_score_by_id,
            cpu_score_by_id,
        })
    }

    /// Versión del esquema entendida por el artefacto.
    pub fn schema_version(&self) -> &str {
        &self.schema
    }

    /// Versión concreta del artefacto.
    pub fn artifact_version(&self) -> &str {
        &self.version
    }

    /// Totales declarados por el artefacto.
    pub fn totals(&self) -> &Totals {
        &self.totals
    }

    /// Parámetros globales del modelo.
    pub fn global(&self) -> &Global {
        &self.global
    }

    /// Celdas publicadas.
    pub fn cells(&self) -> &[Cell] {
        &self.cells
    }

    /// Puntajes de GPU cargados.
    pub fn gpu_scores(&self) -> &[Score] {
        &self.gpu_scores
    }

    /// Puntajes de CPU cargados.
    pub fn cpu_scores(&self) -> &[Score] {
        &self.cpu_scores
    }

    /// Busca una celda por juego, resolución y calidad.
    pub fn cell(&self, game: &str, resolution: &str, quality: Quality) -> Option<&Cell> {
        let key = CellKey {
            game: game.to_owned(),
            resolution: resolution.to_owned(),
            quality,
        };
        self.by_key
            .get(&key)
            .and_then(|index| self.cells.get(*index))
    }

    /// Puntaje de GPU del componente, si existe.
    pub fn gpu_score(&self, component_id: i64) -> Option<f64> {
        self.gpu_score_by_id
            .get(&component_id)
            .map(|(score, _)| *score)
    }

    /// Indica si el puntaje GPU proviene de un chipset derivado.
    pub(crate) fn gpu_score_is_derived(&self, component_id: i64) -> bool {
        self.gpu_score_by_id
            .get(&component_id)
            .is_some_and(|(_, derived)| *derived)
    }

    /// Puntaje de CPU del componente, si existe.
    pub fn cpu_score(&self, component_id: i64) -> Option<f64> {
        self.cpu_score_by_id
            .get(&component_id)
            .map(|(score, _)| *score)
    }
}

fn validate_cell(cell: &Cell) -> Result<(), FpsModelError> {
    let context = format!(
        "celda {}/{}/{}",
        cell.game,
        cell.resolution,
        cell.quality.as_str()
    );
    ensure_text("game", &cell.game, &context)?;
    validate_resolution(&cell.resolution, &context)?;
    validate_gpu(&cell.gpu, &context)?;
    if let Some(cpu) = &cell.cpu {
        validate_cpu(cpu, &context)?;
    }
    Ok(())
}

fn validate_resolution(resolution: &str, context: &str) -> Result<(), FpsModelError> {
    let (width, height) = resolution
        .split_once('x')
        .ok_or_else(|| FpsModelError::InvalidText {
            field: "resolution".to_owned(),
            context: context.to_owned(),
        })?;
    let width = width
        .parse::<u32>()
        .map_err(|_| FpsModelError::InvalidText {
            field: "resolution".to_owned(),
            context: context.to_owned(),
        })?;
    let height = height
        .parse::<u32>()
        .map_err(|_| FpsModelError::InvalidText {
            field: "resolution".to_owned(),
            context: context.to_owned(),
        })?;
    if width == 0 || height == 0 {
        return Err(FpsModelError::InvalidRange {
            field: "resolution".to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn validate_gpu(gpu: &GpuParameters, context: &str) -> Result<(), FpsModelError> {
    ensure_finite("intercept", gpu.intercept, context)?;
    ensure_positive("slope", gpu.slope, context)?;
    ensure_positive("score_min", gpu.score_min, context)?;
    ensure_range("score_min/score_max", gpu.score_min, gpu.score_max, context)?;
    ensure_range(
        "residual_p10/residual_p90",
        gpu.residual_p10,
        gpu.residual_p90,
        context,
    )?;
    if gpu.n == 0 {
        return Err(FpsModelError::InvalidRange {
            field: "n".to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn validate_cpu(cpu: &CpuParameters, context: &str) -> Result<(), FpsModelError> {
    ensure_finite("intercept", cpu.intercept, context)?;
    ensure_positive("cpu_slope", cpu.cpu_slope, context)?;
    ensure_positive("gpu_slope", cpu.gpu_slope, context)?;
    ensure_positive("cpu_score_min", cpu.cpu_score_min, context)?;
    ensure_positive("gpu_score_min", cpu.gpu_score_min, context)?;
    ensure_range(
        "cpu_score_min/cpu_score_max",
        cpu.cpu_score_min,
        cpu.cpu_score_max,
        context,
    )?;
    ensure_range(
        "gpu_score_min/gpu_score_max",
        cpu.gpu_score_min,
        cpu.gpu_score_max,
        context,
    )?;
    ensure_range(
        "residual_p10/residual_p90",
        cpu.residual_p10,
        cpu.residual_p90,
        context,
    )?;
    ensure_between(
        "top_cpu_score",
        cpu.top_cpu_score,
        cpu.cpu_score_min,
        cpu.cpu_score_max,
        context,
    )?;
    ensure_between(
        "top_gpu_score",
        cpu.top_gpu_score,
        cpu.gpu_score_min,
        cpu.gpu_score_max,
        context,
    )?;
    if cpu.n == 0 || cpu.cpus == 0 || cpu.gpus == 0 {
        return Err(FpsModelError::InvalidRange {
            field: "n/cpus/gpus".to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn validate_score_sources(category: &'static str, sources: &[String]) -> Result<(), FpsModelError> {
    if sources.is_empty() {
        return Err(FpsModelError::InvalidText {
            field: format!("score_sources.{category}"),
            context: "la lista está vacía".to_owned(),
        });
    }
    let mut seen = HashSet::with_capacity(sources.len());
    for benchmark in sources {
        ensure_text("benchmark", benchmark, &format!("score_sources.{category}"))?;
        if !seen.insert(benchmark.as_str()) {
            return Err(FpsModelError::InvalidRange {
                field: format!("score_sources.{category}"),
                context: format!("benchmark repetido: {benchmark}"),
            });
        }
    }
    Ok(())
}

fn index_scores(
    category: &'static str,
    records: &[Score],
    allowed: &[String],
) -> Result<HashMap<i64, (f64, bool)>, FpsModelError> {
    let mut index = HashMap::with_capacity(records.len());
    for record in records {
        let context = format!("puntajes de {category}");
        ensure_text("benchmark", &record.benchmark, &context)?;
        ensure_text("name", &record.name, &context)?;
        ensure_text("source_record_id", &record.source_record_id, &context)?;
        ensure_positive("score", record.score, &context)?;
        if record.component_id <= 0 {
            return Err(FpsModelError::InvalidRange {
                field: "component_id".to_owned(),
                context,
            });
        }
        if !allowed.iter().any(|name| name == &record.benchmark) {
            return Err(FpsModelError::UnknownBenchmark {
                benchmark: record.benchmark.clone(),
            });
        }
        if index
            .insert(
                record.component_id,
                (
                    record.score,
                    record.benchmark.starts_with("derived_chipset:"),
                ),
            )
            .is_some()
        {
            return Err(FpsModelError::DuplicateScore {
                category,
                component_id: record.component_id,
            });
        }
    }
    Ok(index)
}

fn validate_global(global: &Global) -> Result<(), FpsModelError> {
    let context = "parámetros globales";
    ensure_positive("gpu_slope", global.gpu_slope, context)?;
    ensure_range(
        "residual_p10/residual_p90",
        global.residual_p10,
        global.residual_p90,
        context,
    )?;
    ensure_range(
        "cpu_residual_p10/cpu_residual_p90",
        global.cpu_residual_p10,
        global.cpu_residual_p90,
        context,
    )?;
    ensure_range(
        "extrapolation_residual_p10/extrapolation_residual_p90",
        global.extrapolation_residual_p10,
        global.extrapolation_residual_p90,
        context,
    )?;
    if global.min_train_gpus == 0 {
        return Err(FpsModelError::InvalidRange {
            field: "min_train_gpus".to_owned(),
            context: context.to_owned(),
        });
    }

    ensure_non_negative("bottleneck.floor", global.bottleneck.floor, context)?;
    ensure_non_negative(
        "bottleneck.tie_margin",
        global.bottleneck.tie_margin,
        context,
    )?;
    let mut labels = HashSet::with_capacity(global.bottleneck.labels.len());
    for label in &global.bottleneck.labels {
        if !labels.insert(*label) {
            return Err(FpsModelError::InvalidRange {
                field: "bottleneck.labels".to_owned(),
                context: "etiqueta repetida".to_owned(),
            });
        }
    }
    if labels.len() != 3
        || !labels.contains(&BottleneckLabel::Cpu)
        || !labels.contains(&BottleneckLabel::Gpu)
        || !labels.contains(&BottleneckLabel::Balanced)
    {
        return Err(FpsModelError::InvalidRange {
            field: "bottleneck.labels".to_owned(),
            context: "se esperan cpu, gpu y balanced".to_owned(),
        });
    }
    Ok(())
}

fn validate_total(field: &'static str, expected: usize, found: usize) -> Result<(), FpsModelError> {
    if expected != found {
        return Err(FpsModelError::TotalsMismatch {
            field,
            expected,
            found,
        });
    }
    Ok(())
}

fn ensure_text(field: &str, value: &str, context: &str) -> Result<(), FpsModelError> {
    if value.trim().is_empty() {
        return Err(FpsModelError::InvalidText {
            field: field.to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn ensure_finite(field: &str, value: f64, context: &str) -> Result<(), FpsModelError> {
    if !value.is_finite() {
        return Err(FpsModelError::InvalidNumber {
            field: field.to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn ensure_positive(field: &str, value: f64, context: &str) -> Result<(), FpsModelError> {
    ensure_finite(field, value, context)?;
    if value <= 0.0 {
        return Err(FpsModelError::InvalidRange {
            field: field.to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn ensure_non_negative(field: &str, value: f64, context: &str) -> Result<(), FpsModelError> {
    ensure_finite(field, value, context)?;
    if value < 0.0 {
        return Err(FpsModelError::InvalidRange {
            field: field.to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn ensure_range(field: &str, low: f64, high: f64, context: &str) -> Result<(), FpsModelError> {
    ensure_positive(field, low, context)?;
    ensure_finite(field, high, context)?;
    if high < low {
        return Err(FpsModelError::InvalidRange {
            field: field.to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}

fn ensure_between(
    field: &str,
    value: f64,
    low: f64,
    high: f64,
    context: &str,
) -> Result<(), FpsModelError> {
    ensure_finite(field, value, context)?;
    if value < low || value > high {
        return Err(FpsModelError::InvalidRange {
            field: field.to_owned(),
            context: context.to_owned(),
        });
    }
    Ok(())
}
