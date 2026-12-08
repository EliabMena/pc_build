//! Configuraciones guardadas (spec 2.3).
//!
//! Se crean sin cuenta y se comparten por su `public_id`, que abre la misma
//! configuración en cualquier navegador. Duplicar genera otro enlace sin
//! alterar el original. El resumen suma precios y consumo conocidos y avisa
//! de los datos que faltan.

mod model;
mod store;

pub use model::{
    ComponentLineInput, Configuration, ConfigurationComponent, ConfigurationPreview,
    ConfigurationSummary, CreateConfiguration, MissingComponent,
};
pub(crate) use model::{NewLine, normalize_public_id};
pub(crate) use store::StoreError;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    response::Response,
    routing::{get, post},
};

use crate::{
    AppState,
    error::{self, ErrorBody},
};

/// Enrutador de configuraciones.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/configurations/preview", post(preview))
        .route("/configurations", post(create))
        .route("/configurations/{public_id}", get(detail))
        .route("/configurations/{public_id}/duplicate", post(duplicate))
}

/// Lee una configuración guardada para reutilizarla en los reportes (spec 2.9).
pub(crate) async fn read_saved(
    db: &sqlx::PgPool,
    public_id: &str,
) -> Result<Option<Configuration>, StoreError> {
    store::read(db, public_id).await
}

/// Calcula el resumen de una configuración sin guardarla.
#[utoipa::path(
    post,
    path = "/configurations/preview",
    tag = "configuraciones",
    operation_id = "preview_configuration",
    summary = "Previsualiza el precio y consumo de una configuración",
    description = "Valida las piezas y devuelve sus datos y resumen usando el catálogo. No crea configuración, enlace público ni evento de uso.",
    request_body = CreateConfiguration,
    responses(
        (status = 200, description = "Vista previa sin persistencia", body = ConfigurationPreview),
        (status = 400, description = "Configuración no válida o pieza fuera del catálogo", body = ErrorBody),
        (status = 413, description = "El cuerpo supera el tamaño máximo que acepta la API", body = ErrorBody),
        (status = 415, description = "El cuerpo no se envió como JSON", body = ErrorBody),
        (status = 422, description = "El JSON es válido, pero algún campo tiene un tipo incorrecto", body = ErrorBody),
        (status = 429, description = "Demasiadas peticiones desde el mismo origen", body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al consultar el catálogo", body = ErrorBody)
    )
)]
pub async fn preview(
    State(state): State<AppState>,
    Json(body): Json<CreateConfiguration>,
) -> Result<Json<ConfigurationPreview>, Response> {
    let request = body
        .validate()
        .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;
    store::preview(state.db(), &request)
        .await
        .map(Json)
        .map_err(store_error)
}

/// Guarda una configuración y genera su enlace público de solo lectura.
#[utoipa::path(
    post,
    path = "/configurations",
    tag = "configuraciones",
    operation_id = "create_configuration",
    summary = "Guarda una configuración y genera su enlace público",
    description = "Acepta una configuración completa o parcial. La respuesta incluye un \
                   public_id que abre la misma configuración en cualquier navegador, sin \
                   cuenta. El resumen suma precios y consumo conocidos y avisa de los \
                   datos faltantes.",
    request_body = CreateConfiguration,
    responses(
        (status = 201, description = "Configuración guardada con su enlace público", body = Configuration),
        (
            status = 400,
            description = "JSON sintácticamente inválido o configuración no válida",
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
        (status = 500, description = "Falla al guardar la configuración", body = ErrorBody)
    )
)]
pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<CreateConfiguration>,
) -> Result<(StatusCode, Json<Configuration>), Response> {
    let request = body
        .validate()
        .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;
    let configuration = store::create(state.db(), &request)
        .await
        .map_err(store_error)?;

    // Evento anónimo para el dashboard (spec 2.9); un fallo no rompe el guardado.
    crate::usage::record_configuration(state.db(), &configuration).await;

    Ok((StatusCode::CREATED, Json(configuration)))
}

/// Abre una configuración por su enlace público de solo lectura.
#[utoipa::path(
    get,
    path = "/configurations/{public_id}",
    tag = "configuraciones",
    operation_id = "get_configuration",
    summary = "Abre una configuración compartida",
    description = "Devuelve exactamente la configuración guardada, con sus piezas y su \
                   resumen. Es pública y de solo lectura.",
    params(("public_id" = String, Path, description = "Identificador público de la configuración")),
    responses(
        (status = 200, description = "Configuración guardada", body = Configuration),
        (status = 400, description = "Enlace no válido", body = ErrorBody),
        (status = 404, description = "La configuración no existe", body = ErrorBody),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al consultar la configuración", body = ErrorBody)
    )
)]
pub async fn detail(
    State(state): State<AppState>,
    Path(public_id): Path<String>,
) -> Result<Json<Configuration>, Response> {
    let public_id = valid_public_id(&public_id)?;

    match store::read(state.db(), &public_id).await {
        Ok(Some(configuration)) => Ok(Json(configuration)),
        Ok(None) => Err(error::response(
            ErrorBody::not_found(),
            StatusCode::NOT_FOUND,
        )),
        Err(failure) => Err(store_error(failure)),
    }
}

/// Duplica una configuración para comparar variantes.
#[utoipa::path(
    post,
    path = "/configurations/{public_id}/duplicate",
    tag = "configuraciones",
    operation_id = "duplicate_configuration",
    summary = "Duplica una configuración compartida",
    description = "Copia las piezas de una configuración en otra con un enlace público \
                   nuevo. El original no cambia.",
    params(("public_id" = String, Path, description = "Identificador público de la configuración")),
    responses(
        (status = 201, description = "Copia de la configuración con su propio enlace", body = Configuration),
        (status = 400, description = "Enlace no válido", body = ErrorBody),
        (status = 404, description = "La configuración no existe", body = ErrorBody),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al duplicar la configuración", body = ErrorBody)
    )
)]
pub async fn duplicate(
    State(state): State<AppState>,
    Path(public_id): Path<String>,
) -> Result<(StatusCode, Json<Configuration>), Response> {
    let public_id = valid_public_id(&public_id)?;

    match store::duplicate(state.db(), &public_id).await {
        Ok(Some(configuration)) => {
            // La copia también es una configuración guardada: cuenta para el
            // dashboard igual que la original (spec 2.9).
            crate::usage::record_configuration(state.db(), &configuration).await;
            Ok((StatusCode::CREATED, Json(configuration)))
        }
        Ok(None) => Err(error::response(
            ErrorBody::not_found(),
            StatusCode::NOT_FOUND,
        )),
        Err(failure) => Err(store_error(failure)),
    }
}

fn valid_public_id(value: &str) -> Result<String, Response> {
    normalize_public_id(value).ok_or_else(|| {
        error::response(
            ErrorBody::new(
                "invalid_public_id",
                "El enlace de la configuración no es válido.",
            ),
            StatusCode::BAD_REQUEST,
        )
    })
}

fn store_error(failure: store::StoreError) -> Response {
    match failure {
        store::StoreError::Invalid { code, message } => {
            error::response(ErrorBody::new(code, message), StatusCode::BAD_REQUEST)
        }
        store::StoreError::NotFound => {
            error::response(ErrorBody::not_found(), StatusCode::NOT_FOUND)
        }
        other => {
            tracing::error!(error = %other, "falló una consulta de configuraciones");
            error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}
