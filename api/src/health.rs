//! `GET /health`: estado del servicio y de la base de datos (spec 2.1).

use axum::{Json, extract::State, http::StatusCode};
use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;

/// Respuesta de `GET /health`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct Health {
    /// Estado general del servicio.
    pub status: &'static str,
    /// Estado de PostgreSQL.
    pub database: &'static str,
}

impl Health {
    /// Servicio y base operativos.
    pub fn ok() -> Self {
        Self {
            status: "ok",
            database: "ok",
        }
    }

    /// Servicio degradado porque la base no respondió.
    pub fn degraded() -> Self {
        Self {
            status: "degraded",
            database: "error",
        }
    }
}

/// Estado de la API y de su base de datos.
#[utoipa::path(
    get,
    path = "/health",
    tag = "salud",
    operation_id = "health",
    summary = "Estado del servicio y de la base de datos",
    responses(
        (status = 200, description = "API y base de datos operativas", body = Health),
        (status = 503, description = "La base de datos no está disponible", body = Health),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = crate::error::ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        )
    )
)]
pub async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    match sqlx::query("SELECT 1").execute(state.db()).await {
        Ok(_) => (StatusCode::OK, Json(Health::ok())),
        Err(failure) => {
            tracing::error!(
                error = %failure,
                "la base de datos no respondió a la consulta de estado"
            );
            (StatusCode::SERVICE_UNAVAILABLE, Json(Health::degraded()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Health;

    #[test]
    fn ok_significa_api_y_base_operativas() {
        assert_eq!(
            Health::ok(),
            Health {
                status: "ok",
                database: "ok",
            }
        );
    }

    #[test]
    fn degradado_significa_base_no_disponible() {
        assert_eq!(
            Health::degraded(),
            Health {
                status: "degraded",
                database: "error",
            }
        );
    }
}
