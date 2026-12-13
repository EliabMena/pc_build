//! Modelo de estimación de FPS precalculado en `datos/` (spec 2.6) y su
//! simulador (spec 2.7).
//!
//! La API no entrena: carga el artefacto publicado y aplica sus parámetros a
//! las consultas del simulador. Si la ruta no está configurada, la API arranca
//! sin modelo y no inventa estimaciones.

mod model;
mod simulation;
mod store;

pub use model::{
    Bottleneck, BottleneckLabel, Cell, CpuParameters, FpsModel, Global, GpuParameters, Quality,
    Score, ScoreSources, Scores, Totals,
};
pub(crate) use simulation::SimulationParams;
pub use simulation::{
    Classification, Confidence, EstimateOrigin, FpsRange, GameEstimate, SimulationReport,
    SimulationRequest, SimulationStatus,
};

use std::{
    env,
    error::Error,
    fmt, fs, io,
    path::{Path, PathBuf},
};

use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    response::Response,
    routing::{get, post},
};
use serde::Serialize;
use sqlx::PgPool;
use utoipa::ToSchema;

use crate::{
    AppState,
    error::{self, ErrorBody},
};

/// Enrutador del simulador de FPS.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/fps/games", get(list_games))
        .route("/fps/simulations", post(simulate))
}

/// Nombres de los juegos disponibles en el catálogo de PostgreSQL.
#[derive(Debug, Serialize, ToSchema)]
pub struct GameList {
    /// Nombres originales ordenados por nombre.
    pub games: Vec<String>,
}

/// Lista los juegos del catálogo, independientemente del modelo de FPS.
#[utoipa::path(
    get,
    path = "/fps/games",
    tag = "FPS",
    operation_id = "list_fps_games",
    summary = "Lista los juegos disponibles para el simulador",
    responses(
        (status = 200, description = "Juegos ordenados por nombre", body = GameList),
        (status = 429, description = "Demasiadas peticiones desde el mismo origen", body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))),
        (status = 500, description = "Falla al consultar los juegos", body = ErrorBody)
    )
)]
pub async fn list_games(State(state): State<AppState>) -> Result<Json<GameList>, Response> {
    let games = store::list_games(state.db()).await.map_err(store_error)?;
    Ok(Json(GameList { games }))
}

/// Simula los FPS de una configuración para uno o varios juegos.
#[utoipa::path(
    post,
    path = "/fps/simulations",
    tag = "FPS",
    operation_id = "simulate_fps",
    summary = "Estima los FPS de una configuración por juego",
    description = "Aplica la prioridad del modelo de FPS: dato directo, estimación por \
                   puntajes, extrapolación o sin datos suficientes. Todo FPS se devuelve \
                   como rango, con confianza, cuello de botella y la etiqueta Estimado.",
    request_body = SimulationRequest,
    responses(
        (status = 200, description = "Estimación por juego", body = SimulationReport),
        (
            status = 400,
            description = "JSON sintácticamente inválido o petición no válida",
            body = ErrorBody
        ),
        (
            status = 413,
            description = "El cuerpo supera el tamaño máximo que acepta la API",
            body = ErrorBody
        ),
        (
            status = 415,
            description = "El cuerpo no se envió como JSON (falta o no es application/json)",
            body = ErrorBody
        ),
        (
            status = 422,
            description = "El JSON es válido, pero algún campo tiene un tipo incorrecto",
            body = ErrorBody
        ),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al consultar los datos de FPS", body = ErrorBody),
        (
            status = 503,
            description = "El modelo de FPS no está configurado",
            body = ErrorBody
        )
    )
)]
pub async fn simulate(
    State(state): State<AppState>,
    Json(body): Json<SimulationRequest>,
) -> Result<Json<SimulationReport>, Response> {
    let params = body
        .validate()
        .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;
    let Some(model) = state.fps_model() else {
        return Err(error::response(
            ErrorBody::new(
                "fps_model_unavailable",
                "El modelo de FPS no está disponible en este servidor.",
            ),
            StatusCode::SERVICE_UNAVAILABLE,
        ));
    };
    let report = estimate(state.db(), model, &params)
        .await
        .map_err(store_error)?;

    // Evento anónimo para el dashboard (spec 2.9); un fallo no rompe la simulación.
    crate::usage::record_simulation(state.db(), &report).await;

    Ok(Json(report))
}

/// Estima los FPS de una configuración para el costo-beneficio (spec 2.8).
///
/// Reutiliza la carga de piezas y de registros directos del simulador para que
/// no exista un segundo cálculo de FPS en la API.
pub(crate) async fn estimate(
    db: &PgPool,
    model: &FpsModel,
    params: &SimulationParams,
) -> Result<SimulationReport, store::StoreError> {
    let hardware = store::load_hardware(db, &params.lines).await?;
    let observations = store::direct_observations(db, params).await?;
    Ok(simulation::simulate(
        model,
        &hardware,
        params,
        &observations,
    ))
}

pub(crate) fn store_error(failure: store::StoreError) -> Response {
    match failure {
        store::StoreError::Invalid { code, message } => {
            error::response(ErrorBody::new(code, message), StatusCode::BAD_REQUEST)
        }
        other => {
            tracing::error!(error = %other, "falló el simulador de FPS");
            error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

/// Variable de entorno con la ruta al artefacto del modelo de FPS.
pub const FPS_MODEL_PATH_ENV: &str = "FPS_MODEL_PATH";

/// Versión del esquema del artefacto que esta API entiende.
pub const SUPPORTED_SCHEMA: &str = "2.6";
/// Versión del artefacto que esta API entiende.
pub const SUPPORTED_VERSION: &str = "2.6.2";

/// Carga el modelo si `FPS_MODEL_PATH` está definida y no vacía.
///
/// Sin la variable devuelve `Ok(None)`: la API arranca sin estimaciones.
/// Con la variable definida, un archivo ausente o inválido es un error.
pub fn load_from_env() -> Result<Option<FpsModel>, FpsModelError> {
    load_from_value(env::var(FPS_MODEL_PATH_ENV))
}

fn load_from_value(
    value: Result<String, env::VarError>,
) -> Result<Option<FpsModel>, FpsModelError> {
    match value {
        Ok(value) => {
            let path = value.trim();
            if path.is_empty() {
                Ok(None)
            } else {
                load(Some(Path::new(path)))
            }
        }
        Err(env::VarError::NotPresent) => Ok(None),
        Err(env::VarError::NotUnicode(_)) => Err(FpsModelError::InvalidEnv {
            name: FPS_MODEL_PATH_ENV,
        }),
    }
}

/// Carga el modelo desde una ruta opcional.
pub fn load(path: Option<&Path>) -> Result<Option<FpsModel>, FpsModelError> {
    let Some(path) = path else {
        return Ok(None);
    };
    match fs::read_to_string(path) {
        Ok(contents) => parse(&contents).map(Some),
        Err(source) if source.kind() == io::ErrorKind::NotFound => Err(FpsModelError::Missing {
            path: path.to_path_buf(),
        }),
        Err(source) => Err(FpsModelError::Io {
            path: path.to_path_buf(),
            source,
        }),
    }
}

/// Valida y construye el modelo a partir del JSON del artefacto.
pub fn parse(json: &str) -> Result<FpsModel, FpsModelError> {
    let artifact: model::Artifact = serde_json::from_str(json)?;
    FpsModel::from_artifact(artifact)
}

/// Errores del cargador del modelo de FPS, con mensaje en español.
#[derive(Debug)]
pub enum FpsModelError {
    /// La ruta configurada no existe.
    Missing { path: PathBuf },
    /// No se pudo leer el archivo.
    Io { path: PathBuf, source: io::Error },
    /// El archivo no es JSON válido o no tiene la forma esperada.
    Json(serde_json::Error),
    /// El esquema no es el que esta API entiende.
    UnsupportedSchema { found: String },
    /// La versión del artefacto no es la que esta API entiende.
    UnsupportedVersion { found: String },
    /// El artefacto no trae celdas.
    EmptyCells,
    /// Los totales declarados no coinciden con el contenido.
    TotalsMismatch {
        field: &'static str,
        expected: usize,
        found: usize,
    },
    /// Un texto obligatorio está vacío o mal formado.
    InvalidText { field: String, context: String },
    /// Un número no es finito.
    InvalidNumber { field: String, context: String },
    /// Un rango o valor obligatorio no es válido.
    InvalidRange { field: String, context: String },
    /// Hay dos celdas para la misma combinación.
    DuplicateCell {
        game: String,
        resolution: String,
        quality: String,
    },
    /// Hay dos puntajes para el mismo componente.
    DuplicateScore {
        category: &'static str,
        component_id: i64,
    },
    /// Un puntaje usa un benchmark que el artefacto no declara.
    UnknownBenchmark { benchmark: String },
    /// La variable de entorno no es texto UTF-8 válido.
    InvalidEnv { name: &'static str },
}

impl fmt::Display for FpsModelError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing { path } => write!(
                formatter,
                "no existe el modelo de FPS configurado: {}",
                path.display()
            ),
            Self::Io { path, source } => write!(
                formatter,
                "no se pudo leer el modelo de FPS {}: {source}",
                path.display()
            ),
            Self::Json(source) => write!(formatter, "modelo de FPS inválido: {source}"),
            Self::UnsupportedSchema { found } => write!(
                formatter,
                "esquema del modelo de FPS no soportado: {found}; se espera {SUPPORTED_SCHEMA}"
            ),
            Self::UnsupportedVersion { found } => write!(
                formatter,
                "versión del modelo de FPS no soportada: {found}; se espera {SUPPORTED_VERSION}"
            ),
            Self::EmptyCells => write!(formatter, "el modelo de FPS no tiene celdas"),
            Self::TotalsMismatch {
                field,
                expected,
                found,
            } => write!(
                formatter,
                "total inconsistente en {field}: se declaran {expected} y hay {found}"
            ),
            Self::InvalidText { field, context } => {
                write!(formatter, "{field} inválido en {context}")
            }
            Self::InvalidNumber { field, context } => {
                write!(formatter, "{field} no es un número finito en {context}")
            }
            Self::InvalidRange { field, context } => {
                write!(formatter, "{field} fuera de rango en {context}")
            }
            Self::DuplicateCell {
                game,
                resolution,
                quality,
            } => write!(
                formatter,
                "celda duplicada para {game} {resolution} {quality}"
            ),
            Self::DuplicateScore {
                category,
                component_id,
            } => write!(
                formatter,
                "puntaje duplicado de {category} para el componente {component_id}"
            ),
            Self::UnknownBenchmark { benchmark } => write!(
                formatter,
                "benchmark desconocido en el modelo de FPS: {benchmark}"
            ),
            Self::InvalidEnv { name } => {
                write!(formatter, "la variable {name} no es texto UTF-8 válido")
            }
        }
    }
}

impl Error for FpsModelError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Io { source, .. } => Some(source),
            Self::Json(source) => Some(source),
            _ => None,
        }
    }
}

impl From<serde_json::Error> for FpsModelError {
    fn from(source: serde_json::Error) -> Self {
        Self::Json(source)
    }
}

#[cfg(test)]
mod tests {
    use std::{env, error::Error, ffi::OsString, path::Path};

    use serde_json::{Value, json};

    use super::{FpsModel, FpsModelError, Quality, load, load_from_value, parse};

    fn artefacto_real() -> Result<String, Box<dyn Error>> {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../datos/modelo_fps.json");
        Ok(std::fs::read_to_string(path)?)
    }

    fn carga_mutada(
        cambio: impl FnOnce(&mut Value) -> Result<(), Box<dyn Error>>,
    ) -> Result<Result<FpsModel, FpsModelError>, Box<dyn Error>> {
        let mut value: Value = serde_json::from_str(&artefacto_real()?)?;
        cambio(&mut value)?;
        Ok(parse(&serde_json::to_string(&value)?))
    }

    fn cambiar_valor(value: &mut Value, ruta: &str, nuevo: Value) -> Result<(), Box<dyn Error>> {
        let destino = value
            .pointer_mut(ruta)
            .ok_or_else(|| format!("falta {ruta} en el artefacto"))?;
        *destino = nuevo;
        Ok(())
    }

    #[test]
    fn carga_el_artefacto_real() -> Result<(), Box<dyn Error>> {
        let model = parse(&artefacto_real()?)?;

        assert_eq!(model.artifact_version(), "2.6.2");
        assert_eq!(model.schema_version(), "2.6");
        assert_eq!(model.cells().len(), model.totals().modeled_cells);
        assert_eq!(
            model
                .cells()
                .iter()
                .filter(|cell| cell.cpu.is_some())
                .count(),
            model.totals().cpu_modeled_cells
        );
        assert!(
            model
                .cell("Apex Legends", "1920x1080", Quality::Medium)
                .is_some()
        );
        assert!(
            model
                .cell("Juego que no está", "1920x1080", Quality::Medium)
                .is_none()
        );
        assert!(model.gpu_score(19941).is_some());
        assert!(model.cpu_score(1).is_some());
        Ok(())
    }

    #[test]
    fn sin_ruta_no_carga_y_no_falla() -> Result<(), Box<dyn Error>> {
        assert!(matches!(load(None), Ok(None)));
        Ok(())
    }

    #[test]
    fn sin_variable_no_carga() -> Result<(), Box<dyn Error>> {
        assert!(matches!(
            load_from_value(Err(env::VarError::NotPresent)),
            Ok(None)
        ));
        Ok(())
    }

    #[test]
    fn variable_vacia_no_carga() -> Result<(), Box<dyn Error>> {
        assert!(matches!(load_from_value(Ok(String::new())), Ok(None)));
        assert!(matches!(load_from_value(Ok("   ".to_owned())), Ok(None)));
        Ok(())
    }

    #[test]
    fn variable_no_unicode_falla() -> Result<(), Box<dyn Error>> {
        let valor = Err(env::VarError::NotUnicode(OsString::from("modelo")));

        assert!(matches!(
            load_from_value(valor),
            Err(FpsModelError::InvalidEnv { .. })
        ));
        Ok(())
    }

    #[test]
    fn archivo_ausente_falla() {
        let path = std::env::temp_dir().join("pc_builder_modelo_fps_inexistente_2_6_1.json");

        assert!(matches!(
            load(Some(&path)),
            Err(FpsModelError::Missing { .. })
        ));
    }

    #[test]
    fn json_malformado_falla() {
        assert!(matches!(parse("{"), Err(FpsModelError::Json(_))));
    }

    #[test]
    fn rechaza_schema_desconocido() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| cambiar_valor(value, "/schema", json!("2.7")))?;

        assert!(matches!(
            result,
            Err(FpsModelError::UnsupportedSchema { .. })
        ));
        Ok(())
    }

    #[test]
    fn rechaza_version_desconocida() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| cambiar_valor(value, "/version", json!("9.9.9")))?;

        assert!(matches!(
            result,
            Err(FpsModelError::UnsupportedVersion { .. })
        ));
        Ok(())
    }

    #[test]
    fn rechaza_totales_inconsistentes() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| cambiar_valor(value, "/totals/modeled_cells", json!(0)))?;

        assert!(matches!(
            result,
            Err(FpsModelError::TotalsMismatch {
                field: "modeled_cells",
                ..
            })
        ));
        Ok(())
    }

    #[test]
    fn rechaza_celda_sin_juego() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| cambiar_valor(value, "/cells/0/game", json!("")))?;

        assert!(matches!(result, Err(FpsModelError::InvalidText { .. })));
        Ok(())
    }

    #[test]
    fn rechaza_rango_invertido() -> Result<(), Box<dyn Error>> {
        let result =
            carga_mutada(|value| cambiar_valor(value, "/cells/0/gpu/residual_p90", json!(0.1)))?;

        assert!(matches!(result, Err(FpsModelError::InvalidRange { .. })));
        Ok(())
    }

    #[test]
    fn rechaza_celda_duplicada() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| {
            let celdas = value["cells"]
                .as_array_mut()
                .ok_or("el artefacto no trae celdas")?;
            let primera = celdas
                .first()
                .cloned()
                .ok_or("el artefacto no trae celdas")?;
            celdas.push(primera);
            Ok(())
        })?;

        assert!(matches!(result, Err(FpsModelError::DuplicateCell { .. })));
        Ok(())
    }

    #[test]
    fn rechaza_benchmark_desconocido() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| {
            cambiar_valor(
                value,
                "/scores/gpu/0/benchmark",
                json!("benchmark_inventado"),
            )
        })?;

        assert!(matches!(
            result,
            Err(FpsModelError::UnknownBenchmark { .. })
        ));
        Ok(())
    }

    #[test]
    fn rechaza_puntaje_duplicado() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| {
            let puntajes = value["scores"]["gpu"]
                .as_array_mut()
                .ok_or("el artefacto no trae puntajes de GPU")?;
            let primero = puntajes
                .first()
                .cloned()
                .ok_or("el artefacto no trae puntajes de GPU")?;
            puntajes.push(primero);
            Ok(())
        })?;

        assert!(matches!(
            result,
            Err(FpsModelError::DuplicateScore {
                category: "gpu",
                ..
            })
        ));
        Ok(())
    }

    #[test]
    fn rechaza_puntaje_no_positivo() -> Result<(), Box<dyn Error>> {
        let result = carga_mutada(|value| cambiar_valor(value, "/scores/cpu/0/score", json!(0.0)))?;

        assert!(matches!(result, Err(FpsModelError::InvalidRange { .. })));
        Ok(())
    }
}
