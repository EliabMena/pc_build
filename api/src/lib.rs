//! Núcleo de la API de PC Builder.
//!
//! Incluye las migraciones del esquema (spec 1.4) y el esqueleto del servicio
//! (spec 2.1): `GET /health` con el estado de PostgreSQL, errores uniformes,
//! contrato OpenAPI publicado en `/openapi.json`, documentación navegable en
//! `/docs`, un log por petición y límite de peticiones por origen.

pub mod error;
pub mod migrations;
pub mod openapi;
pub mod ratelimit;
pub mod telemetry;

pub use error::{ApiError, ErrorBody};
pub use migrations::MIGRATOR;
pub use openapi::ApiDoc;
pub use ratelimit::RateLimit;

use axum::{Json, Router, extract::State, http::StatusCode, middleware, routing::get};
use serde::Serialize;
use sqlx::PgPool;
use utoipa::{OpenApi, ToSchema};
use utoipa_swagger_ui::SwaggerUi;

/// Estado compartido por los manejadores HTTP.
#[derive(Clone)]
pub struct AppState {
    db: PgPool,
}

/// Respuesta de `GET /health`.
#[derive(Debug, PartialEq, Eq, Serialize, ToSchema)]
pub struct Health {
    /// Estado general del servicio (`ok` o `degraded`).
    #[schema(example = "ok")]
    pub status: String,
    /// Estado de la base de datos (`ok` o `error`).
    #[schema(example = "ok")]
    pub database: String,
}

/// Construye el enrutador de la API con la configuración del entorno.
pub fn app(db: PgPool) -> Router {
    app_with_rate_limit(db, RateLimit::from_env())
}

/// Construye el enrutador de la API con un límite de peticiones explícito.
pub fn app_with_rate_limit(db: PgPool, limits: RateLimit) -> Router {
    let router = Router::new()
        .route("/health", get(health))
        .with_state(AppState { db });

    // `SwaggerUi` publica `/openapi.json` y la página navegable en `/docs`.
    // Su comodín de recursos atiende también rutas inexistentes; la capa de
    // respuesta convierte ese 404 en el cuerpo uniforme.
    let docs = Router::from(SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi()))
        .layer(middleware::map_response(error::uniform_docs_not_found));
    let router = router.merge(docs);

    // Los fallbacks se aplican después del merge: sus rutas (`/openapi.json` y
    // `/docs`) solo admiten GET y también deben responder con el error uniforme.
    let router = router
        .fallback(error::not_found)
        .method_not_allowed_fallback(error::method_not_allowed);

    limits
        .apply(router)
        .layer(middleware::from_fn(telemetry::log_request))
}

/// Estado del servicio y de la base de datos.
#[utoipa::path(
    get,
    path = "/health",
    tag = "salud",
    responses(
        (status = 200, description = "Servicio y base de datos disponibles", body = Health),
        (status = 503, description = "La base de datos no está disponible", body = Health)
    )
)]
pub async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    match sqlx::query("SELECT 1").execute(&state.db).await {
        Ok(_) => health_response(true),
        Err(failure) => {
            tracing::error!(
                detail = %failure,
                "la base de datos no respondió al chequeo de salud"
            );
            health_response(false)
        }
    }
}

fn health_response(database_ok: bool) -> (StatusCode, Json<Health>) {
    if database_ok {
        (
            StatusCode::OK,
            Json(Health {
                status: "ok".to_owned(),
                database: "ok".to_owned(),
            }),
        )
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(Health {
                status: "degraded".to_owned(),
                database: "error".to_owned(),
            }),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::{Health, health_response};
    use axum::http::StatusCode;

    #[test]
    fn version_no_esta_vacia() {
        assert!(!env!("CARGO_PKG_VERSION").is_empty());
    }

    #[test]
    fn health_ok_cuando_la_base_responde() {
        let (status, body) = health_response(true);
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            body.0,
            Health {
                status: "ok".to_owned(),
                database: "ok".to_owned(),
            }
        );
    }

    #[test]
    fn health_degradado_cuando_la_base_falla() {
        let (status, body) = health_response(false);
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(
            body.0,
            Health {
                status: "degraded".to_owned(),
                database: "error".to_owned(),
            }
        );
    }
}
