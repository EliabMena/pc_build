//! Dashboard agregado y reporte por configuración (spec 2.9).
//!
//! El dashboard resume los eventos de uso anónimos en PostgreSQL: piezas más
//! elegidas, errores de compatibilidad, rangos de presupuesto, juegos más
//! consultados y cobertura de los FPS por origen. No expone datos personales.
//! El reporte por configuración reúne las piezas, la compatibilidad, el
//! consumo, los FPS estimados y el costo en un documento exportable; los FPS
//! siempre llevan la nota de estimación y las fuentes se citan como «dataset».

mod model;
mod store;

pub use model::{
    BUDGET_BANDS, BudgetBand, BudgetRangeCount, CompatibilityErrorCount, ConfigurationReport,
    DASHBOARD_TOP, DashboardReport, DataCoverage, FPS_ESTIMATION_NOTE, GameQueryCount,
    ReportRequest, SOURCE_NOTE, SelectedComponent,
};

use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    response::Response,
    routing::{get, post},
};

use crate::{
    AppState, compatibility,
    configurations::{self, ComponentLineInput, NewLine, normalize_public_id},
    error::{self, ErrorBody},
    fps::{self, SimulationRequest},
};

/// Enrutador del dashboard y de los reportes.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/dashboard", get(dashboard))
        .route("/reports/configurations", post(configuration_report))
}

/// Devuelve el dashboard agregado y anónimo.
#[utoipa::path(
    get,
    path = "/dashboard",
    tag = "reportes",
    operation_id = "get_dashboard",
    summary = "Dashboard agregado y anónimo de uso",
    description = "Resume los eventos de uso anónimos: piezas más elegidas, errores de \
                   compatibilidad más frecuentes, rangos de presupuesto, juegos más \
                   consultados y cobertura de los FPS por origen. No expone datos \
                   personales ni el enlace de ninguna configuración.",
    responses(
        (status = 200, description = "Dashboard agregado", body = DashboardReport),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al agregar los eventos de uso", body = ErrorBody)
    )
)]
pub async fn dashboard(State(state): State<AppState>) -> Result<Json<DashboardReport>, Response> {
    let report = store::dashboard(state.db()).await.map_err(store_error)?;
    Ok(Json(report))
}

/// Genera el reporte exportable de una configuración guardada.
#[utoipa::path(
    post,
    path = "/reports/configurations",
    tag = "reportes",
    operation_id = "configuration_report",
    summary = "Reporte exportable de una configuración",
    description = "Reúne las piezas, la compatibilidad, el consumo, los FPS estimados y el \
                   costo de una configuración guardada. Los FPS se publican como rango con \
                   confianza y la nota de estimación siempre está presente; las fuentes se \
                   citan como «dataset».",
    request_body = ReportRequest,
    responses(
        (status = 200, description = "Reporte de la configuración", body = ConfigurationReport),
        (
            status = 400,
            description = "Enlace no válido o petición no válida",
            body = ErrorBody
        ),
        (status = 404, description = "La configuración no existe", body = ErrorBody),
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
        (status = 500, description = "Falla al generar el reporte", body = ErrorBody),
        (
            status = 503,
            description = "El modelo de FPS no está configurado",
            body = ErrorBody
        )
    )
)]
pub async fn configuration_report(
    State(state): State<AppState>,
    Json(body): Json<ReportRequest>,
) -> Result<Json<ConfigurationReport>, Response> {
    let public_id = required_public_id(body.public_id.as_deref())?;
    let Some(model) = state.fps_model() else {
        return Err(error::response(
            ErrorBody::new(
                "fps_model_unavailable",
                "El modelo de FPS no está disponible en este servidor.",
            ),
            StatusCode::SERVICE_UNAVAILABLE,
        ));
    };

    let Some(configuration) = configurations::read_saved(state.db(), &public_id)
        .await
        .map_err(|failure| {
            tracing::error!(error = %failure, "falló la lectura de la configuración del reporte");
            error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
        })?
    else {
        return Err(error::response(
            ErrorBody::not_found(),
            StatusCode::NOT_FOUND,
        ));
    };

    let lines: Vec<NewLine> = configuration
        .components
        .iter()
        .map(|line| NewLine {
            category: line.category,
            component_id: line.component.id,
            quantity: line.quantity,
        })
        .collect();
    let simulation = SimulationRequest {
        components: lines
            .iter()
            .map(|line| ComponentLineInput {
                category: Some(line.category.as_str().to_owned()),
                component_id: Some(line.component_id),
                quantity: Some(i64::from(line.quantity)),
            })
            .collect(),
        games: body.games,
        resolution: body.resolution,
        quality: body.quality,
    }
    .validate()
    .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;

    let compatibility = compatibility::evaluate_lines(state.db(), &lines)
        .await
        .map_err(compatibility::store_error)?;
    let fps = fps::estimate(state.db(), model, &simulation)
        .await
        .map_err(fps::store_error)?;

    Ok(Json(ConfigurationReport {
        configuration,
        compatibility,
        fps,
        sources: vec!["dataset".to_owned()],
        notes: vec![
            FPS_ESTIMATION_NOTE.to_owned(),
            SOURCE_NOTE.to_owned(),
            "El consumo se estima en el backend con los datos del catálogo; un dato \
             faltante queda como no verificable."
                .to_owned(),
        ],
    }))
}

fn required_public_id(value: Option<&str>) -> Result<String, Response> {
    let Some(value) = value else {
        return Err(error::response(
            ErrorBody::new(
                "missing_public_id",
                "Indica el enlace de la configuración a reportar.",
            ),
            StatusCode::BAD_REQUEST,
        ));
    };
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
    tracing::error!(error = %failure, "falló la agregación de los eventos de uso");
    error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
}

#[cfg(test)]
mod tests {
    use super::required_public_id;

    #[test]
    fn sin_enlace_el_reporte_se_rechaza() {
        let error = required_public_id(None).err();
        assert!(error.is_some());
    }

    #[test]
    fn un_enlace_mal_formado_se_rechaza() {
        assert!(required_public_id(Some("no-es-uuid")).is_err());
    }

    #[test]
    fn un_enlace_canonico_se_normaliza() {
        let normalized = required_public_id(Some("0E7AAD7B-0D9B-4E0B-9D2D-9C3C7B9A1F11")).ok();

        assert_eq!(
            normalized.as_deref(),
            Some("0e7aad7b-0d9b-4e0b-9d2d-9c3c7b9a1f11")
        );
    }
}
