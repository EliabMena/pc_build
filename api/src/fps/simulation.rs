//! Simulador de FPS (spec 2.7).
//!
//! Aplica la prioridad del modelo precalculado (spec 2.6) a una configuración
//! y a uno o varios juegos: dato directo, modelo por puntajes, extrapolación o
//! "sin datos suficientes". Ningún FPS sale sin rango, confianza y etiqueta
//! "Estimado"; la API no inventa números.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    catalog::Category,
    configurations::{ComponentLineInput, CreateConfiguration, NewLine},
    error::ErrorBody,
};

use super::{BottleneckLabel, Cell, CpuParameters, FpsModel, Quality};

/// Etiqueta obligatoria de todo FPS publicado.
pub const ESTIMATED_LABEL: &str = "Estimado";

/// Límite superior de la clasificación "injugable" (FPS central).
pub const UNPLAYABLE_MAX_FPS: f64 = 30.0;
/// Límite superior de la clasificación "jugable" (FPS central).
pub const PLAYABLE_MAX_FPS: f64 = 60.0;
/// Límite superior de la clasificación "fluido" (FPS central).
pub const FLUID_MAX_FPS: f64 = 120.0;

/// Cuerpo del simulador.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
pub struct SimulationRequest {
    /// Piezas de la configuración; puede ser parcial. Solo CPU y GPU influyen
    /// en la estimación.
    #[serde(default)]
    pub components: Vec<ComponentLineInput>,
    /// Juegos a simular, por su nombre del catálogo de juegos.
    #[serde(default)]
    pub games: Vec<String>,
    /// Resolución: `1080p`, `1440p` o `4K`.
    pub resolution: Option<String>,
    /// Calidad gráfica: `low`, `medium`, `high` o `ultra`.
    pub quality: Option<String>,
}

/// Juego ya validado y normalizado para buscar en el modelo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GameRequest {
    /// Nombre tal como lo envió el cliente.
    pub(crate) name: String,
    /// Clave en minúsculas para comparar con el catálogo y los datos directos.
    pub(crate) key: String,
}

/// Petición validada antes de consultar la base.
#[derive(Debug, Clone)]
pub(crate) struct SimulationParams {
    /// Líneas de la configuración, ya validadas por el spec 2.3.
    pub(crate) lines: Vec<NewLine>,
    /// Juegos pedidos, sin repetidos.
    pub(crate) games: Vec<GameRequest>,
    /// Resolución canónica del dataset, por ejemplo `1920x1080`.
    pub(crate) resolution: String,
    /// Calidad gráfica validada.
    pub(crate) quality: Quality,
}

impl SimulationRequest {
    /// Valida el cuerpo y devuelve la petición lista para consultar.
    pub(crate) fn validate(&self) -> Result<SimulationParams, ErrorBody> {
        let configuration = CreateConfiguration {
            components: self.components.clone(),
        }
        .validate()?;
        let games = validate_games(&self.games)?;
        let resolution = match clean(self.resolution.as_deref()) {
            Some(value) => normalize_resolution(value).ok_or_else(|| {
                ErrorBody::new(
                    "invalid_resolution",
                    "La resolución debe ser 1080p, 1440p o 4K.",
                )
            })?,
            None => {
                return Err(ErrorBody::new(
                    "missing_resolution",
                    "Indica la resolución: 1080p, 1440p o 4K.",
                ));
            }
        };
        let quality = match clean(self.quality.as_deref()) {
            Some(value) => parse_quality(value).ok_or_else(|| {
                ErrorBody::new(
                    "invalid_quality",
                    "La calidad debe ser low, medium, high o ultra.",
                )
            })?,
            None => {
                return Err(ErrorBody::new(
                    "missing_quality",
                    "Indica la calidad: low, medium, high o ultra.",
                ));
            }
        };

        Ok(SimulationParams {
            lines: configuration.lines,
            games,
            resolution,
            quality,
        })
    }
}

fn validate_games(values: &[String]) -> Result<Vec<GameRequest>, ErrorBody> {
    let mut games = Vec::with_capacity(values.len());
    let mut seen = HashSet::with_capacity(values.len());
    for value in values {
        let name = value.trim();
        if name.is_empty() {
            return Err(ErrorBody::new(
                "invalid_game",
                "Cada juego debe tener un nombre no vacío.",
            ));
        }
        let key = name.to_lowercase();
        if seen.insert(key.clone()) {
            games.push(GameRequest {
                name: name.to_owned(),
                key,
            });
        }
    }
    if games.is_empty() {
        return Err(ErrorBody::new(
            "missing_games",
            "Indica al menos un juego para simular.",
        ));
    }
    Ok(games)
}

fn clean(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|value| !value.is_empty())
}

/// Normaliza una resolución aceptada al formato del dataset.
pub(crate) fn normalize_resolution(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    let canonical = match normalized.as_str() {
        "1080p" | "1920x1080" => "1920x1080",
        "1440p" | "2560x1440" => "2560x1440",
        "4k" | "2160p" | "3840x2160" => "3840x2160",
        _ => return None,
    };
    Some(canonical.to_owned())
}

fn parse_quality(value: &str) -> Option<Quality> {
    match value.trim().to_ascii_lowercase().as_str() {
        "low" => Some(Quality::Low),
        "medium" => Some(Quality::Medium),
        "high" => Some(Quality::High),
        "ultra" => Some(Quality::Ultra),
        _ => None,
    }
}

/// Pieza mínima para estimar FPS.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct HardwarePart {
    /// Identificador del catálogo, que enlaza con los puntajes del artefacto.
    pub(crate) id: i64,
    /// Nombre comercial, solo para mensajes.
    pub(crate) name: String,
}

/// CPU y GPU de la configuración; cualquiera puede faltar.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Hardware {
    /// CPU elegida.
    pub(crate) cpu: Option<HardwarePart>,
    /// GPU elegida.
    pub(crate) gpu: Option<HardwarePart>,
}

/// Registro directo de `fps_benchmarks` (spec 1.6).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct DirectObservation {
    /// GPU medida.
    pub(crate) gpu_id: i64,
    /// CPU medida, si la fuente la declara.
    pub(crate) cpu_id: Option<i64>,
    /// Juego en minúsculas.
    pub(crate) game_key: String,
    /// Mínimo observado.
    pub(crate) fps_min: f64,
    /// Máximo observado.
    pub(crate) fps_max: f64,
    /// `true` si la fuente declara la medición como medida.
    pub(crate) measured: bool,
}

impl DirectObservation {
    fn point(&self) -> f64 {
        (self.fps_min + self.fps_max) / 2.0
    }
}

#[derive(Debug, Clone)]
struct DirectCell {
    point_sum: f64,
    records: u32,
    fps_min: f64,
    fps_max: f64,
    measured_n: u32,
    cpus: HashSet<i64>,
}

#[derive(Debug, Clone, Default)]
struct DirectData {
    exact: HashMap<(i64, i64, String), DirectCell>,
    any_cpu: HashMap<(i64, String), DirectCell>,
}

impl DirectData {
    fn from_observations(observations: &[DirectObservation]) -> Self {
        let mut exact = HashMap::new();
        let mut any_cpu = HashMap::new();
        for observation in observations {
            let key = (observation.gpu_id, observation.game_key.clone());
            any_cpu
                .entry(key)
                .and_modify(|cell: &mut DirectCell| cell.add(observation))
                .or_insert_with(|| DirectCell::new(observation));
            if let Some(cpu_id) = observation.cpu_id {
                let key = (observation.gpu_id, cpu_id, observation.game_key.clone());
                exact
                    .entry(key)
                    .and_modify(|cell: &mut DirectCell| cell.add(observation))
                    .or_insert_with(|| DirectCell::new(observation));
            }
        }
        Self { exact, any_cpu }
    }
}

impl DirectCell {
    fn new(observation: &DirectObservation) -> Self {
        let mut cpus = HashSet::new();
        if let Some(cpu_id) = observation.cpu_id {
            cpus.insert(cpu_id);
        }
        Self {
            point_sum: observation.point(),
            records: 1,
            fps_min: observation.fps_min,
            fps_max: observation.fps_max,
            measured_n: u32::from(observation.measured),
            cpus,
        }
    }

    fn add(&mut self, observation: &DirectObservation) {
        self.point_sum += observation.point();
        self.records += 1;
        self.fps_min = self.fps_min.min(observation.fps_min);
        self.fps_max = self.fps_max.max(observation.fps_max);
        self.measured_n += u32::from(observation.measured);
        if let Some(cpu_id) = observation.cpu_id {
            self.cpus.insert(cpu_id);
        }
    }

    fn point(&self) -> f64 {
        self.point_sum / f64::from(self.records)
    }

    fn cpu_count(&self) -> u32 {
        u32::try_from(self.cpus.len()).unwrap_or(u32::MAX)
    }
}

/// Estado de un juego simulado.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SimulationStatus {
    /// Hay una estimación con rango.
    Ok,
    /// No hay datos suficientes; no se devuelve ningún FPS.
    Insufficient,
}

/// Origen del FPS según la prioridad del spec 2.6.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum EstimateOrigin {
    /// Dato directo del dataset.
    Direct,
    /// Modelo a partir de puntajes de rendimiento.
    Estimated,
    /// Extrapolación desde una GPU similar.
    Extrapolated,
    /// Sin datos suficientes.
    Insufficient,
}

/// Confianza de la estimación.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Confidence {
    /// Dato medido o modelo dentro del rango entrenado.
    Alta,
    /// Dato estimado por la fuente o modelo con holgura.
    Media,
    /// Extrapolación, fuera de rango o sin ajuste por CPU.
    Baja,
}

/// Clasificación orientativa del FPS central.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Classification {
    /// Menos de 30 FPS.
    Injugable,
    /// De 30 a menos de 60 FPS.
    Jugable,
    /// De 60 a menos de 120 FPS.
    Fluido,
    /// 120 FPS o más.
    AltaTasaRefresco,
}

/// Rango de FPS; nunca se publica solo el punto.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, ToSchema)]
pub struct FpsRange {
    /// Mínimo del rango.
    pub min: f64,
    /// FPS central.
    pub point: f64,
    /// Máximo del rango.
    pub max: f64,
}

/// Resultado por juego.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct GameEstimate {
    /// Juego consultado.
    pub game: String,
    /// `ok` si hay FPS; `insufficient` si no hay datos.
    pub status: SimulationStatus,
    /// FPS con rango; `null` si no hay datos suficientes.
    pub fps: Option<FpsRange>,
    /// Confianza de la estimación; `null` sin FPS.
    pub confidence: Option<Confidence>,
    /// Origen del dato.
    pub origin: EstimateOrigin,
    /// Cuello de botella estimado; `null` si falta el modelo de CPU.
    pub bottleneck: Option<BottleneckLabel>,
    /// Explicación del cuello de botella en español.
    pub bottleneck_note: String,
    /// Clasificación orientativa; `null` sin FPS.
    pub classification: Option<Classification>,
    /// Etiqueta obligatoria `Estimado`; `null` sin FPS.
    pub label: Option<String>,
    /// Mensaje en español sobre el origen y los datos faltantes.
    pub message: String,
}

/// Informe del simulador.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct SimulationReport {
    /// Resolución canónica usada, por ejemplo `1920x1080`.
    pub resolution: String,
    /// Calidad usada.
    pub quality: String,
    /// Piezas obligatorias que faltan para estimar FPS.
    pub missing: Vec<Category>,
    /// Resultado por juego, en el orden solicitado.
    pub results: Vec<GameEstimate>,
    /// Nota permanente de estimación.
    pub notes: Vec<String>,
}

/// Simula cada juego con la configuración y los datos directos disponibles.
pub(crate) fn simulate(
    model: &FpsModel,
    hardware: &Hardware,
    params: &SimulationParams,
    observations: &[DirectObservation],
) -> SimulationReport {
    let direct = DirectData::from_observations(observations);
    let missing = missing_categories(hardware);
    let results = params
        .games
        .iter()
        .map(|game| estimate_game(model, hardware, params, &direct, game, &missing))
        .collect();

    SimulationReport {
        resolution: params.resolution.clone(),
        quality: params.quality.as_str().to_owned(),
        missing,
        results,
        notes: vec![
            "Los valores son aproximados y provienen de datasets públicos.".to_owned(),
            "Los FPS son estimados y se muestran como rango con su confianza.".to_owned(),
        ],
    }
}

fn missing_categories(hardware: &Hardware) -> Vec<Category> {
    let mut missing = Vec::with_capacity(2);
    if hardware.cpu.is_none() {
        missing.push(Category::Cpu);
    }
    if hardware.gpu.is_none() {
        missing.push(Category::Gpu);
    }
    missing
}

fn estimate_game(
    model: &FpsModel,
    hardware: &Hardware,
    params: &SimulationParams,
    direct: &DirectData,
    game: &GameRequest,
    missing: &[Category],
) -> GameEstimate {
    let Some(gpu) = &hardware.gpu else {
        return insufficient(game, "falta la GPU en la configuración.", missing);
    };
    let gpu_score = model.gpu_score(gpu.id);
    let cpu_score = hardware
        .cpu
        .as_ref()
        .and_then(|cpu| model.cpu_score(cpu.id));
    let cell = find_cell(model, &game.name, &params.resolution, params.quality);
    let missing_cpu = hardware.cpu.is_none();

    if let Some(cpu) = &hardware.cpu
        && let Some(exact) = direct.exact.get(&(gpu.id, cpu.id, game.key.clone()))
    {
        let (bottleneck, bottleneck_note) = bottleneck(
            model,
            cell.and_then(|cell| cell.cpu.as_ref()),
            gpu_score,
            cpu_score,
        );
        let confidence = if exact.measured_n > 0 {
            Confidence::Alta
        } else {
            Confidence::Media
        };
        return ok_estimate(
            game,
            exact,
            confidence,
            EstimateOrigin::Direct,
            bottleneck,
            bottleneck_note,
            "Dato directo del dataset para GPU, CPU, juego, resolución y calidad.",
        );
    }

    if hardware.cpu.is_some()
        && let Some(cell) = cell
        && let Some(cpu_model) = &cell.cpu
        && let (Some(gpu_score), Some(cpu_score)) = (gpu_score, cpu_score)
        && let Some(mut estimate) = cpu_model_estimate(model, cpu_model, gpu_score, cpu_score, game)
    {
        if model.gpu_score_is_derived(gpu.id) {
            estimate.confidence = Some(Confidence::Baja);
        }
        return append_missing(estimate, missing);
    }

    if hardware.cpu.is_some()
        && let Some(any_cpu) = direct.any_cpu.get(&(gpu.id, game.key.clone()))
    {
        let (bottleneck, bottleneck_note) = (None, no_cpu_bottleneck());
        let mut estimate = ok_estimate(
            game,
            any_cpu,
            Confidence::Baja,
            EstimateOrigin::Direct,
            bottleneck,
            bottleneck_note,
            "Dato directo de la GPU, pero sin registro para esta CPU: el FPS no incluye el efecto de la CPU.",
        );
        estimate.message.push_str(&missing_cpu_message());
        return estimate;
    }

    if hardware.cpu.is_none()
        && let Some(any_cpu) = direct.any_cpu.get(&(gpu.id, game.key.clone()))
    {
        // Alta exige un único CPU identificado en el registro. Si la fuente no
        // declara CPU, el FPS no incluye ajuste por CPU y no puede ser Alta.
        let confidence = if any_cpu.measured_n > 0 && any_cpu.cpu_count() == 1 {
            Confidence::Alta
        } else {
            Confidence::Media
        };
        let (bottleneck, bottleneck_note) = (None, no_cpu_bottleneck());
        return append_missing(
            ok_estimate(
                game,
                any_cpu,
                confidence,
                EstimateOrigin::Direct,
                bottleneck,
                bottleneck_note,
                "Dato directo del dataset para GPU, juego, resolución y calidad.",
            ),
            missing,
        );
    }

    if let (Some(cell), Some(gpu_score)) = (cell, gpu_score) {
        let point = (cell.gpu.intercept + cell.gpu.slope * gpu_score.ln()).exp();
        let range = range(
            point,
            model.global().residual_p10,
            model.global().residual_p90,
        );
        let inside = (cell.gpu.score_min..=cell.gpu.score_max).contains(&gpu_score);
        let mut estimate = estimate_payload(
            game,
            range,
            if inside && !model.gpu_score_is_derived(gpu.id) {
                Confidence::Media
            } else {
                Confidence::Baja
            },
            EstimateOrigin::Estimated,
            None,
            no_cpu_bottleneck(),
            "Estimación por modelo desde puntajes de rendimiento; el error se mide con GPUs no vistas.",
        );
        if !missing_cpu {
            estimate.message.push_str(&missing_cpu_message());
        }
        return append_missing(estimate, missing);
    }

    if let Some(extrapolated) = extrapolate(model, hardware, direct, game) {
        let mut estimate = extrapolated;
        if !missing_cpu {
            estimate.message.push_str(&missing_cpu_message());
        }
        return append_missing(estimate, missing);
    }

    let reason = if gpu_score.is_none() {
        "la GPU no tiene puntaje de rendimiento y no hay dato directo"
    } else {
        "el juego/resolución/calidad no tiene datos suficientes"
    };
    insufficient(game, reason, missing)
}

fn ok_estimate(
    game: &GameRequest,
    cell: &DirectCell,
    confidence: Confidence,
    origin: EstimateOrigin,
    bottleneck: Option<BottleneckLabel>,
    bottleneck_note: String,
    message: &str,
) -> GameEstimate {
    estimate_payload(
        game,
        FpsRange {
            min: round(cell.fps_min),
            point: round(cell.point()),
            max: round(cell.fps_max),
        },
        confidence,
        origin,
        bottleneck,
        bottleneck_note,
        message,
    )
}

fn estimate_payload(
    game: &GameRequest,
    range: FpsRange,
    confidence: Confidence,
    origin: EstimateOrigin,
    bottleneck: Option<BottleneckLabel>,
    bottleneck_note: String,
    message: &str,
) -> GameEstimate {
    GameEstimate {
        game: game.name.clone(),
        status: SimulationStatus::Ok,
        fps: Some(range),
        confidence: Some(confidence),
        origin,
        bottleneck,
        bottleneck_note,
        classification: Some(classify(range.point)),
        label: Some(ESTIMATED_LABEL.to_owned()),
        message: message.to_owned(),
    }
}

fn append_missing(mut estimate: GameEstimate, missing: &[Category]) -> GameEstimate {
    append_missing_in_place(&mut estimate, missing);
    estimate
}

fn append_missing_in_place(estimate: &mut GameEstimate, missing: &[Category]) {
    if missing.contains(&Category::Cpu) {
        estimate
            .message
            .push_str(" Falta la CPU en la configuración: el FPS no incluye ajuste por CPU.");
    }
}

fn insufficient(game: &GameRequest, reason: &str, missing: &[Category]) -> GameEstimate {
    let mut message = format!("Sin datos suficientes: {reason}");
    if missing.contains(&Category::Cpu) {
        message.push_str(" Falta la CPU en la configuración.");
    }
    if missing.contains(&Category::Gpu) {
        message.push_str(" Falta la GPU en la configuración.");
    }
    GameEstimate {
        game: game.name.clone(),
        status: SimulationStatus::Insufficient,
        fps: None,
        confidence: None,
        origin: EstimateOrigin::Insufficient,
        bottleneck: None,
        bottleneck_note: "Sin datos suficientes para estimar el cuello de botella.".to_owned(),
        classification: None,
        label: None,
        message,
    }
}

fn find_cell<'a>(
    model: &'a FpsModel,
    game: &str,
    resolution: &str,
    quality: Quality,
) -> Option<&'a Cell> {
    model.cells().iter().find(|cell| {
        cell.game.eq_ignore_ascii_case(game)
            && cell.resolution == resolution
            && cell.quality == quality
    })
}

fn cpu_model_estimate(
    model: &FpsModel,
    cpu_model: &CpuParameters,
    gpu_score: f64,
    cpu_score: f64,
    game: &GameRequest,
) -> Option<GameEstimate> {
    if gpu_score <= 0.0 || cpu_score <= 0.0 {
        return None;
    }
    let point = (cpu_model.intercept
        + cpu_model.gpu_slope * gpu_score.ln()
        + cpu_model.cpu_slope * cpu_score.ln())
    .exp();
    let range = range(
        point,
        model.global().cpu_residual_p10,
        model.global().cpu_residual_p90,
    );
    let inside = (cpu_model.gpu_score_min..=cpu_model.gpu_score_max).contains(&gpu_score)
        && (cpu_model.cpu_score_min..=cpu_model.cpu_score_max).contains(&cpu_score);
    let (bottleneck, bottleneck_note) =
        bottleneck(model, Some(cpu_model), Some(gpu_score), Some(cpu_score));
    Some(estimate_payload(
        game,
        range,
        if inside {
            Confidence::Media
        } else {
            Confidence::Baja
        },
        EstimateOrigin::Estimated,
        bottleneck,
        bottleneck_note,
        "Estimación por modelo desde puntajes de GPU y CPU; el error se mide con GPUs no vistas.",
    ))
}

fn extrapolate(
    model: &FpsModel,
    hardware: &Hardware,
    direct: &DirectData,
    game: &GameRequest,
) -> Option<GameEstimate> {
    let target = hardware.gpu.as_ref()?;
    let target_score = model.gpu_score(target.id)?;
    let slope = model.global().gpu_slope;
    if target_score <= 0.0 || slope <= 0.0 {
        return None;
    }
    let mut neighbors: Vec<(f64, f64, i64)> = Vec::new();
    for ((gpu_id, game_key), cell) in &direct.any_cpu {
        if game_key != &game.key {
            continue;
        }
        let Some(info) = model.gpu_score(*gpu_id) else {
            continue;
        };
        if info <= 0.0 {
            continue;
        }
        neighbors.push((info, cell.point(), *gpu_id));
    }
    let (neighbor_score, neighbor_fps, _) = neighbors.into_iter().min_by(|a, b| {
        let left = (target_score / a.0).ln().abs();
        let right = (target_score / b.0).ln().abs();
        left.total_cmp(&right)
            .then_with(|| a.0.total_cmp(&b.0))
            .then_with(|| a.2.cmp(&b.2))
    })?;
    let ratio = target_score / neighbor_score;
    let point = neighbor_fps * ratio.powf(slope);
    let range = range(
        point,
        model.global().extrapolation_residual_p10,
        model.global().extrapolation_residual_p90,
    );
    Some(estimate_payload(
        game,
        range,
        Confidence::Baja,
        EstimateOrigin::Extrapolated,
        None,
        "Extrapolación por puntaje: no hay datos de CPU suficientes para estimar el cuello de botella."
            .to_owned(),
        "Extrapolación desde una GPU similar por puntaje de rendimiento; confianza baja.",
    ))
}

fn bottleneck(
    model: &FpsModel,
    cpu_model: Option<&CpuParameters>,
    gpu_score: Option<f64>,
    cpu_score: Option<f64>,
) -> (Option<BottleneckLabel>, String) {
    let (Some(cpu_model), Some(gpu_score), Some(cpu_score)) = (cpu_model, gpu_score, cpu_score)
    else {
        return (None, no_cpu_bottleneck());
    };
    if gpu_score <= 0.0 || cpu_score <= 0.0 {
        return (
            None,
            "Puntaje no utilizable para estimar el cuello de botella.".to_owned(),
        );
    }
    let base = (cpu_model.intercept
        + cpu_model.gpu_slope * gpu_score.ln()
        + cpu_model.cpu_slope * cpu_score.ln())
    .exp();
    let top_gpu = (cpu_model.intercept
        + cpu_model.gpu_slope * cpu_model.top_gpu_score.ln()
        + cpu_model.cpu_slope * cpu_score.ln())
    .exp();
    let top_cpu = (cpu_model.intercept
        + cpu_model.gpu_slope * gpu_score.ln()
        + cpu_model.cpu_slope * cpu_model.top_cpu_score.ln())
    .exp();
    let gain_gpu = top_gpu / base - 1.0;
    let gain_cpu = top_cpu / base - 1.0;
    let limits = &model.global().bottleneck;
    let label = if gain_gpu.max(gain_cpu) < limits.floor {
        BottleneckLabel::Balanced
    } else if gain_cpu > gain_gpu + limits.tie_margin {
        BottleneckLabel::Cpu
    } else if gain_gpu > gain_cpu + limits.tie_margin {
        BottleneckLabel::Gpu
    } else {
        BottleneckLabel::Balanced
    };
    let note = match label {
        BottleneckLabel::Cpu => "Limita la CPU.",
        BottleneckLabel::Gpu => "Limita la GPU.",
        BottleneckLabel::Balanced => "GPU y CPU equilibrados.",
    };
    (Some(label), note.to_owned())
}

fn no_cpu_bottleneck() -> String {
    "Sin datos de CPU para este juego/resolución/calidad: no se estima el cuello de botella."
        .to_owned()
}

fn missing_cpu_message() -> String {
    " No hay datos de CPU para este juego/resolución/calidad: el FPS no incluye ajuste por CPU."
        .to_owned()
}

fn range(point: f64, p10: f64, p90: f64) -> FpsRange {
    FpsRange {
        min: round(point * p10.min(1.0)),
        point: round(point),
        max: round(point * p90.max(1.0)),
    }
}

fn round(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

/// Clasifica el FPS central con los umbrales publicados.
pub(crate) fn classify(point: f64) -> Classification {
    if point < UNPLAYABLE_MAX_FPS {
        Classification::Injugable
    } else if point < PLAYABLE_MAX_FPS {
        Classification::Jugable
    } else if point < FLUID_MAX_FPS {
        Classification::Fluido
    } else {
        Classification::AltaTasaRefresco
    }
}

#[cfg(test)]
mod tests {
    use std::{error::Error, path::Path};

    use super::{
        Classification, Confidence, DirectObservation, EstimateOrigin, GameRequest, Hardware,
        HardwarePart, SimulationParams, SimulationStatus, classify, normalize_resolution, simulate,
    };
    use crate::fps::{Quality, parse as parse_model};

    fn model() -> Result<crate::fps::FpsModel, Box<dyn Error>> {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../datos/modelo_fps.json");
        Ok(parse_model(&std::fs::read_to_string(path)?)?)
    }

    fn params(game: &str) -> SimulationParams {
        SimulationParams {
            lines: Vec::new(),
            games: vec![GameRequest {
                name: game.to_owned(),
                key: game.to_lowercase(),
            }],
            resolution: "1920x1080".to_owned(),
            quality: Quality::Medium,
        }
    }

    fn gpu_only(id: i64) -> Hardware {
        Hardware {
            cpu: None,
            gpu: Some(HardwarePart {
                id,
                name: "GPU".to_owned(),
            }),
        }
    }

    fn derived_model() -> Result<crate::fps::FpsModel, Box<dyn Error>> {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../datos/modelo_fps.json");
        let mut artifact: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(path)?)?;
        let mut score = artifact["scores"]["gpu"]
            .as_array()
            .ok_or("faltan puntajes GPU")?
            .iter()
            .find(|score| score["component_id"] == 19941)
            .ok_or("falta puntaje de referencia")?
            .clone();
        score["component_id"] = 999999.into();
        score["benchmark"] = "derived_chipset:blender_opendata".into();
        artifact["scores"]["gpu"]
            .as_array_mut()
            .ok_or("faltan puntajes GPU")?
            .push(score);
        artifact["score_sources"]["gpu"]
            .as_array_mut()
            .ok_or("faltan fuentes GPU")?
            .push("derived_chipset:blender_opendata".into());
        artifact["totals"]["scored_gpus"] = artifact["scores"]["gpu"]
            .as_array()
            .ok_or("faltan puntajes GPU")?
            .len()
            .into();
        Ok(parse_model(&artifact.to_string())?)
    }

    #[test]
    fn puntaje_derivado_limita_confianza_del_modelo_gpu() -> Result<(), Box<dyn Error>> {
        let model = derived_model()?;
        let derived = simulate(&model, &gpu_only(999999), &params("Apex Legends"), &[]);
        let original = simulate(&model, &gpu_only(19941), &params("Apex Legends"), &[]);
        assert_eq!(derived.results[0].origin, EstimateOrigin::Estimated);
        assert_eq!(derived.results[0].confidence, Some(Confidence::Baja));
        assert_eq!(original.results[0].confidence, Some(Confidence::Media));
        assert_eq!(derived.results[0].fps, original.results[0].fps);
        Ok(())
    }

    #[test]
    fn puntaje_derivado_limita_confianza_del_modelo_cpu() -> Result<(), Box<dyn Error>> {
        let model = derived_model()?;
        let mut hardware = gpu_only(999999);
        hardware.cpu = Some(HardwarePart {
            id: 3,
            name: "CPU".to_owned(),
        });
        let derived = simulate(&model, &hardware, &params("Apex Legends"), &[]);
        hardware.gpu.as_mut().ok_or("falta GPU")?.id = 19941;
        let original = simulate(&model, &hardware, &params("Apex Legends"), &[]);
        assert_eq!(derived.results[0].origin, EstimateOrigin::Estimated);
        assert_eq!(derived.results[0].confidence, Some(Confidence::Baja));
        assert_eq!(original.results[0].confidence, Some(Confidence::Media));
        assert_eq!(derived.results[0].fps, original.results[0].fps);
        Ok(())
    }

    #[test]
    fn medicion_directa_de_gpu_derivada_conserva_confianza_alta() -> Result<(), Box<dyn Error>> {
        let model = derived_model()?;
        let observation = DirectObservation {
            gpu_id: 999999,
            cpu_id: Some(3),
            game_key: "apex legends".to_owned(),
            fps_min: 90.0,
            fps_max: 110.0,
            measured: true,
        };
        let mut hardware = gpu_only(999999);
        hardware.cpu = Some(HardwarePart {
            id: 3,
            name: "CPU".to_owned(),
        });
        let report = simulate(&model, &hardware, &params("Apex Legends"), &[observation]);
        assert_eq!(report.results[0].origin, EstimateOrigin::Direct);
        assert_eq!(report.results[0].confidence, Some(Confidence::Alta));
        Ok(())
    }

    #[test]
    fn normaliza_las_resoluciones_del_spec() {
        assert_eq!(normalize_resolution("1080p").as_deref(), Some("1920x1080"));
        assert_eq!(normalize_resolution("1440P").as_deref(), Some("2560x1440"));
        assert_eq!(normalize_resolution("4K").as_deref(), Some("3840x2160"));
        assert_eq!(normalize_resolution("3440x1440"), None);
    }

    #[test]
    fn clasifica_el_fps_central() {
        assert_eq!(classify(29.9), Classification::Injugable);
        assert_eq!(classify(30.0), Classification::Jugable);
        assert_eq!(classify(59.9), Classification::Jugable);
        assert_eq!(classify(60.0), Classification::Fluido);
        assert_eq!(classify(119.9), Classification::Fluido);
        assert_eq!(classify(120.0), Classification::AltaTasaRefresco);
    }

    #[test]
    fn usa_el_dato_directo_cuando_coincide_gpu_y_cpu() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = Hardware {
            cpu: Some(HardwarePart {
                id: 3,
                name: "CPU".to_owned(),
            }),
            gpu: Some(HardwarePart {
                id: 19941,
                name: "GPU".to_owned(),
            }),
        };
        let observations = vec![DirectObservation {
            gpu_id: 19941,
            cpu_id: Some(3),
            game_key: "apex legends".to_owned(),
            fps_min: 90.0,
            fps_max: 110.0,
            measured: true,
        }];

        let report = simulate(&model, &hardware, &params("Apex Legends"), &observations);

        let result = &report.results[0];
        assert_eq!(result.status, SimulationStatus::Ok);
        assert_eq!(result.origin, EstimateOrigin::Direct);
        assert_eq!(result.confidence, Some(Confidence::Alta));
        assert_eq!(result.label.as_deref(), Some("Estimado"));
        assert_eq!(
            result.fps.map(|fps| (fps.min, fps.point, fps.max)),
            Some((90.0, 100.0, 110.0))
        );
        assert_eq!(result.classification, Some(Classification::Fluido));
        Ok(())
    }

    #[test]
    fn promedia_los_registros_directos_y_conserva_los_extremos() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = Hardware {
            cpu: Some(HardwarePart {
                id: 3,
                name: "CPU".to_owned(),
            }),
            gpu: Some(HardwarePart {
                id: 19941,
                name: "GPU".to_owned(),
            }),
        };
        let observations = vec![
            DirectObservation {
                gpu_id: 19941,
                cpu_id: Some(3),
                game_key: "apex legends".to_owned(),
                fps_min: 80.0,
                fps_max: 120.0,
                measured: false,
            },
            DirectObservation {
                gpu_id: 19941,
                cpu_id: Some(3),
                game_key: "apex legends".to_owned(),
                fps_min: 100.0,
                fps_max: 140.0,
                measured: false,
            },
        ];

        let report = simulate(&model, &hardware, &params("Apex Legends"), &observations);
        let result = &report.results[0];

        assert_eq!(
            result.fps.map(|fps| (fps.min, fps.point, fps.max)),
            Some((80.0, 110.0, 140.0))
        );
        assert_eq!(result.confidence, Some(Confidence::Media));
        Ok(())
    }

    #[test]
    fn estima_con_el_modelo_de_cpu_y_gpu() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = Hardware {
            cpu: Some(HardwarePart {
                id: 3,
                name: "CPU".to_owned(),
            }),
            gpu: Some(HardwarePart {
                id: 19941,
                name: "GPU".to_owned(),
            }),
        };

        let report = simulate(&model, &hardware, &params("Apex Legends"), &[]);
        let result = &report.results[0];

        assert_eq!(result.origin, EstimateOrigin::Estimated);
        assert_eq!(result.confidence, Some(Confidence::Media));
        assert!(result.bottleneck.is_some());
        let fps = result.fps.ok_or("debe traer rango")?;
        assert!(fps.min < fps.point && fps.point < fps.max);
        Ok(())
    }

    #[test]
    fn sin_gpu_no_publica_fps_e_indica_que_falta() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = Hardware::default();

        let report = simulate(&model, &hardware, &params("Apex Legends"), &[]);

        assert_eq!(report.missing.len(), 2);
        let result = &report.results[0];
        assert_eq!(result.status, SimulationStatus::Insufficient);
        assert!(result.fps.is_none());
        assert!(result.label.is_none());
        assert!(result.message.contains("Falta la GPU"));
        Ok(())
    }

    #[test]
    fn medido_sin_cpu_identificada_no_alcanza_confianza_alta() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = gpu_only(19941);
        let observations = vec![DirectObservation {
            gpu_id: 19941,
            cpu_id: None,
            game_key: "apex legends".to_owned(),
            fps_min: 90.0,
            fps_max: 110.0,
            measured: true,
        }];

        let report = simulate(&model, &hardware, &params("Apex Legends"), &observations);
        let result = &report.results[0];

        assert_eq!(result.origin, EstimateOrigin::Direct);
        assert_eq!(result.confidence, Some(Confidence::Media));
        assert!(result.bottleneck.is_none());
        assert!(result.message.contains("Falta la CPU"));
        Ok(())
    }

    #[test]
    fn medido_con_una_cpu_identificada_mantiene_confianza_alta() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = gpu_only(19941);
        let observations = vec![DirectObservation {
            gpu_id: 19941,
            cpu_id: Some(3),
            game_key: "apex legends".to_owned(),
            fps_min: 90.0,
            fps_max: 110.0,
            measured: true,
        }];

        let report = simulate(&model, &hardware, &params("Apex Legends"), &observations);
        let result = &report.results[0];

        assert_eq!(result.origin, EstimateOrigin::Direct);
        assert_eq!(result.confidence, Some(Confidence::Alta));
        Ok(())
    }

    #[test]
    fn extrapola_sin_modelo_de_la_celda() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let hardware = gpu_only(19942);
        let observations = vec![DirectObservation {
            gpu_id: 19941,
            cpu_id: None,
            game_key: "juego sin modelo".to_owned(),
            fps_min: 80.0,
            fps_max: 120.0,
            measured: true,
        }];

        let report = simulate(
            &model,
            &hardware,
            &params("Juego sin modelo"),
            &observations,
        );
        let result = &report.results[0];

        assert_eq!(result.origin, EstimateOrigin::Extrapolated);
        assert_eq!(result.confidence, Some(Confidence::Baja));
        let fps = result.fps.ok_or("debe traer rango")?;
        assert!(fps.point > 0.0);
        assert!(fps.min <= fps.point && fps.point <= fps.max);
        Ok(())
    }

    #[test]
    fn sin_datos_no_inventa_un_numero() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let report = simulate(&model, &gpu_only(19941), &params("Juego inexistente"), &[]);
        let result = &report.results[0];

        assert_eq!(result.status, SimulationStatus::Insufficient);
        assert!(result.fps.is_none());
        assert!(result.label.is_none());
        assert_eq!(result.origin, EstimateOrigin::Insufficient);
        Ok(())
    }
}
