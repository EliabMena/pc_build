//! Errores uniformes de la API (spec 2.1).
//!
//! Toda respuesta de error tiene la forma `{ "code": "...", "message": "..." }`.
//! El mensaje se escribe en español para la persona usuaria; el detalle técnico
//! solo aparece en los logs.

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Cuerpo uniforme de las respuestas de error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct ErrorBody {
    /// Código estable que el cliente puede interpretar.
    pub code: String,
    /// Mensaje en español, sin detalle técnico.
    pub message: String,
}

/// Error de la API con su representación HTTP uniforme.
#[derive(Debug)]
pub struct ApiError {
    status: StatusCode,
    body: ErrorBody,
    detail: Option<String>,
}

impl ApiError {
    /// Crea un error con su estado HTTP, código y mensaje.
    pub fn new(status: StatusCode, code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            status,
            body: ErrorBody {
                code: code.into(),
                message: message.into(),
            },
            detail: None,
        }
    }

    /// Error interno. El detalle técnico se queda en los logs.
    pub fn internal(detail: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            body: ErrorBody {
                code: "internal_error".to_owned(),
                message: "Ocurrió un error interno. Intenta de nuevo más tarde.".to_owned(),
            },
            detail: Some(detail.into()),
        }
    }

    /// Ruta inexistente.
    pub fn not_found() -> Self {
        Self::new(
            StatusCode::NOT_FOUND,
            "not_found",
            "No se encontró el recurso solicitado.",
        )
    }

    /// Demasiadas peticiones desde un mismo origen.
    pub fn too_many_requests(wait_seconds: u64) -> Self {
        let message = match wait_seconds {
            0 => "Demasiadas solicitudes. Intenta de nuevo en unos segundos.".to_owned(),
            1 => "Demasiadas solicitudes. Intenta de nuevo en 1 segundo.".to_owned(),
            seconds => format!("Demasiadas solicitudes. Intenta de nuevo en {seconds} segundos."),
        };
        Self::new(StatusCode::TOO_MANY_REQUESTS, "too_many_requests", message)
    }

    /// Código estable del error.
    pub fn code(&self) -> &str {
        &self.body.code
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let Self {
            status,
            body,
            detail,
        } = self;

        if let Some(detail) = detail {
            tracing::error!(
                status = status.as_u16(),
                code = %body.code,
                detail = %detail,
                "error en la API"
            );
        }

        (status, Json(body)).into_response()
    }
}

/// Manejador para rutas desconocidas: 404 con el mismo cuerpo de error.
pub async fn not_found() -> ApiError {
    ApiError::not_found()
}

/// Normaliza el 404 de Swagger UI cuando falta un recurso de `/docs`.
///
/// La página de documentación registra un comodín que atiende cualquier ruta
/// bajo `/docs`; sin esta capa, un recurso inexistente respondería con un 404
/// sin cuerpo y rompería el contrato de errores uniformes.
pub async fn uniform_docs_not_found(response: Response) -> Response {
    if response.status() == StatusCode::NOT_FOUND {
        ApiError::not_found().into_response()
    } else {
        response
    }
}

/// Manejador para métodos no permitidos en una ruta existente.
pub async fn method_not_allowed() -> ApiError {
    ApiError::new(
        StatusCode::METHOD_NOT_ALLOWED,
        "method_not_allowed",
        "El método HTTP no está permitido para este recurso.",
    )
}

#[cfg(test)]
mod tests {
    use super::{ApiError, ErrorBody};
    use axum::{body::to_bytes, http::StatusCode, response::IntoResponse};

    #[tokio::test]
    async fn el_error_interno_no_expone_el_detalle() {
        let response = ApiError::internal("conexión rechazada en 127.0.0.1:5432").into_response();

        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        let body = to_bytes(response.into_body(), 1024).await;
        let body = body
            .ok()
            .and_then(|bytes| serde_json::from_slice::<ErrorBody>(&bytes).ok());

        assert_eq!(
            body,
            Some(ErrorBody {
                code: "internal_error".to_owned(),
                message: "Ocurrió un error interno. Intenta de nuevo más tarde.".to_owned(),
            })
        );
    }

    #[tokio::test]
    async fn el_limite_de_peticiones_indica_cuando_reintentar() {
        let response = ApiError::too_many_requests(7).into_response();

        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        let body = to_bytes(response.into_body(), 1024).await;
        let body = body
            .ok()
            .and_then(|bytes| serde_json::from_slice::<ErrorBody>(&bytes).ok());

        assert_eq!(
            body,
            Some(ErrorBody {
                code: "too_many_requests".to_owned(),
                message: "Demasiadas solicitudes. Intenta de nuevo en 7 segundos.".to_owned(),
            })
        );
    }

    #[test]
    fn el_404_usa_el_codigo_estable() {
        assert_eq!(ApiError::not_found().code(), "not_found");
    }
}
