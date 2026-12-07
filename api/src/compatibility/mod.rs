//! Validador de compatibilidad (spec 2.4) y consumo estimado (spec 2.5).
//!
//! Evalúa una configuración completa o parcial, sin guardarla o desde su
//! enlace público. Devuelve una lista de resultados por regla con su gravedad,
//! las piezas involucradas y una explicación en español. Un dato ausente es
//! `no_verificable`, nunca compatible. El informe incluye además el consumo
//! estimado y la potencia mínima y sugerida de la fuente.

mod consumption;
mod model;
mod rules;
mod store;

pub use model::{
    CompatibilityMeasurements, CompatibilityReport, CompatibilityRequest, CompatibilityResult,
    ComponentRef, ConsumptionPart, ConsumptionStatus, MissingConsumption, OverallStatus,
    PowerConsumption, Severity,
};
pub(crate) use rules::is_canonical_code;
pub(crate) use store::StoreError;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    response::Response,
    routing::{get, post},
};
use sqlx::PgPool;

use crate::{
    AppState,
    configurations::{CreateConfiguration, NewLine, normalize_public_id},
    error::{self, ErrorBody},
};

/// Enrutador del validador.
pub fn router() -> Router<AppState> {
    Router::new().route("/compatibility", post(check)).route(
        "/configurations/{public_id}/compatibility",
        get(check_saved),
    )
}

/// Evalúa piezas ya validadas; lo reutiliza el costo-beneficio (spec 2.8).
pub(crate) async fn evaluate_lines(
    db: &PgPool,
    lines: &[NewLine],
) -> Result<CompatibilityReport, StoreError> {
    store::evaluate_lines(db, lines).await
}

/// Valida una configuración sin guardarla.
#[utoipa::path(
    post,
    path = "/compatibility",
    tag = "compatibilidad",
    operation_id = "check_compatibility",
    summary = "Valida una configuración completa o parcial",
    description = "Evalúa las piezas indicadas y devuelve un resultado por regla con su \
                   gravedad, las piezas involucradas y una explicación en español. Un dato \
                   faltante produce un resultado no verificable; nunca se supone compatible.",
    request_body = CompatibilityRequest,
    responses(
        (status = 200, description = "Informe de compatibilidad", body = CompatibilityReport),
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
        (status = 500, description = "Falla al evaluar la configuración", body = ErrorBody)
    )
)]
pub async fn check(
    State(state): State<AppState>,
    Json(body): Json<CompatibilityRequest>,
) -> Result<Json<CompatibilityReport>, Response> {
    let request = CreateConfiguration {
        components: body.components,
    }
    .validate()
    .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;

    let report = store::evaluate_lines(state.db(), &request.lines)
        .await
        .map_err(store_error)?;

    // Evento anónimo para el dashboard (spec 2.9); un fallo no rompe la validación.
    crate::usage::record_compatibility(state.db(), &report).await;

    Ok(Json(report))
}

/// Valida una configuración guardada por su enlace público.
#[utoipa::path(
    get,
    path = "/configurations/{public_id}/compatibility",
    tag = "compatibilidad",
    operation_id = "check_saved_compatibility",
    summary = "Valida una configuración compartida",
    description = "Evalúa las piezas de una configuración guardada y devuelve el mismo \
                   informe que la validación en vivo. Es pública y de solo lectura.",
    params(("public_id" = String, Path, description = "Identificador público de la configuración")),
    responses(
        (status = 200, description = "Informe de compatibilidad", body = CompatibilityReport),
        (status = 400, description = "Enlace no válido", body = ErrorBody),
        (status = 404, description = "La configuración no existe", body = ErrorBody),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al evaluar la configuración", body = ErrorBody)
    )
)]
pub async fn check_saved(
    State(state): State<AppState>,
    Path(public_id): Path<String>,
) -> Result<Json<CompatibilityReport>, Response> {
    let public_id = normalize_public_id(&public_id).ok_or_else(|| {
        error::response(
            ErrorBody::new(
                "invalid_public_id",
                "El enlace de la configuración no es válido.",
            ),
            StatusCode::BAD_REQUEST,
        )
    })?;

    match store::evaluate_saved(state.db(), &public_id).await {
        Ok(Some(report)) => Ok(Json(report)),
        Ok(None) => Err(error::response(
            ErrorBody::not_found(),
            StatusCode::NOT_FOUND,
        )),
        Err(failure) => Err(store_error(failure)),
    }
}

pub(crate) fn store_error(failure: store::StoreError) -> Response {
    match failure {
        store::StoreError::Invalid { code, message } => {
            error::response(ErrorBody::new(code, message), StatusCode::BAD_REQUEST)
        }
        other => {
            tracing::error!(error = %other, "falló el validador de compatibilidad");
            error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}
