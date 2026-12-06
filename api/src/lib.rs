//! Núcleo de la API de PC Builder.
//!
//! Incluye las migraciones del esquema (spec 1.4) y lo mínimo para el
//! entorno local: `GET /health` con el estado de PostgreSQL. El contrato
//! OpenAPI y el resto de las rutas llegan en el spec 2.1.

pub mod migrations;

pub use migrations::MIGRATOR;

use axum::{Json, Router, extract::State, http::StatusCode, routing::get};
use serde::Serialize;
use sqlx::PgPool;

/// Estado compartido por los manejadores HTTP.
#[derive(Clone)]
pub struct AppState {
    db: PgPool,
}

/// Respuesta de `GET /health`.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Health {
    pub status: &'static str,
    pub database: &'static str,
}

/// Construye el enrutador de la API.
pub fn app(db: PgPool) -> Router {
    Router::new()
        .route("/health", get(health))
        .with_state(AppState { db })
}

async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    let database_ok = sqlx::query("SELECT 1").execute(&state.db).await.is_ok();
    health_response(database_ok)
}

fn health_response(database_ok: bool) -> (StatusCode, Json<Health>) {
    if database_ok {
        (
            StatusCode::OK,
            Json(Health {
                status: "ok",
                database: "ok",
            }),
        )
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(Health {
                status: "degraded",
                database: "error",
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
                status: "ok",
                database: "ok",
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
                status: "degraded",
                database: "error",
            }
        );
    }
}
