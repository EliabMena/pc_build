//! Errores uniformes de la API (spec 2.1).
//!
//! Toda respuesta de error usa un cuerpo con `code` estable y `message` en
//! español. El detalle técnico se registra solo en los logs.

use axum::{
    Json,
    extract::Request,
    http::{StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use utoipa::ToSchema;

/// Cuerpo uniforme de error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct ErrorBody {
    /// Código estable para clientes y pruebas.
    pub code: String,
    /// Mensaje legible en español; nunca incluye detalle técnico.
    pub message: String,
}

impl ErrorBody {
    /// Construye un cuerpo de error a partir de su código y mensaje.
    pub fn new(code: &'static str, message: &'static str) -> Self {
        Self {
            code: code.to_owned(),
            message: message.to_owned(),
        }
    }

    /// El recurso solicitado no existe.
    pub fn not_found() -> Self {
        Self::new("not_found", "No se encontró el recurso solicitado.")
    }

    /// El método HTTP no está permitido para esta ruta.
    pub fn method_not_allowed() -> Self {
        Self::new(
            "method_not_allowed",
            "El método HTTP no está permitido para esta ruta.",
        )
    }

    /// Se superó el límite de peticiones por origen.
    pub fn rate_limited() -> Self {
        Self::new(
            "rate_limited",
            "Demasiadas peticiones. Intenta de nuevo en unos segundos.",
        )
    }

    /// La petición no se pudo interpretar.
    pub fn bad_request() -> Self {
        Self::new("bad_request", "La petición no es válida.")
    }

    /// El cuerpo supera el tamaño que la API acepta.
    pub fn payload_too_large() -> Self {
        Self::new(
            "payload_too_large",
            "El cuerpo de la petición es demasiado grande.",
        )
    }

    /// El cuerpo no usa el tipo de contenido que la API acepta.
    pub fn unsupported_media_type() -> Self {
        Self {
            code: "unsupported_media_type".to_owned(),
            message:
                "El cuerpo debe enviarse como JSON con la cabecera Content-Type: application/json."
                    .to_owned(),
        }
    }

    /// El JSON es sintácticamente válido, pero algún campo no tiene el tipo
    /// esperado. El detalle de serde no se expone al cliente.
    pub fn invalid_body() -> Self {
        Self::new(
            "invalid_body",
            "Algunos campos del cuerpo no tienen el tipo esperado.",
        )
    }

    /// Falla interna sin detalle expuesto al cliente.
    pub fn internal() -> Self {
        Self::new(
            "internal_error",
            "Ocurrió un error interno. Intenta de nuevo más tarde.",
        )
    }
}

/// Respuesta JSON con el estado HTTP indicado.
pub fn response(body: ErrorBody, status: StatusCode) -> Response {
    (status, Json(body)).into_response()
}

/// Normaliza los 400, 404, 405, 413, 415 y 422 que no sean JSON, como los de
/// Swagger UI o los rechazos de extracción de parámetros, para que toda la API
/// use el mismo cuerpo de error. Los rechazos de `Json` llegan como texto
/// plano con detalle de serde; aquí se sustituyen por un mensaje en español.
pub async fn normalize(request: Request, next: Next) -> Response {
    let current = next.run(request).await;
    let status = current.status();

    if !matches!(
        status,
        StatusCode::BAD_REQUEST
            | StatusCode::NOT_FOUND
            | StatusCode::METHOD_NOT_ALLOWED
            | StatusCode::PAYLOAD_TOO_LARGE
            | StatusCode::UNSUPPORTED_MEDIA_TYPE
            | StatusCode::UNPROCESSABLE_ENTITY
    ) {
        return current;
    }

    let already_json = current
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|value| value.as_bytes().starts_with(b"application/json"));
    if already_json {
        return current;
    }

    tracing::debug!(
        status = status.as_u16(),
        "respuesta sin cuerpo uniforme convertida"
    );

    // Axum calcula `Allow` al responder 405; al rehacer el cuerpo hay que
    // conservarla para que el cliente sepa qué métodos sí están permitidos.
    let allow = current.headers().get(header::ALLOW).cloned();

    let mut normalized = match status {
        StatusCode::NOT_FOUND => response(ErrorBody::not_found(), status),
        StatusCode::METHOD_NOT_ALLOWED => response(ErrorBody::method_not_allowed(), status),
        StatusCode::PAYLOAD_TOO_LARGE => response(ErrorBody::payload_too_large(), status),
        StatusCode::UNSUPPORTED_MEDIA_TYPE => response(ErrorBody::unsupported_media_type(), status),
        StatusCode::UNPROCESSABLE_ENTITY => response(ErrorBody::invalid_body(), status),
        _ => response(ErrorBody::bad_request(), status),
    };

    if let Some(allow) = allow {
        normalized.headers_mut().insert(header::ALLOW, allow);
    }

    normalized
}

/// Ruta desconocida.
pub async fn not_found() -> Response {
    response(ErrorBody::not_found(), StatusCode::NOT_FOUND)
}

/// Método no permitido en una ruta existente.
pub async fn method_not_allowed() -> Response {
    response(
        ErrorBody::method_not_allowed(),
        StatusCode::METHOD_NOT_ALLOWED,
    )
}

#[cfg(test)]
mod tests {
    use std::error::Error;

    use axum::{
        body::{Body, to_bytes},
        http::{Request, StatusCode, header},
    };
    use tower::ServiceExt;

    use super::ErrorBody;

    #[tokio::test]
    async fn la_ruta_desconocida_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
        let router = axum::Router::new().fallback(super::not_found);
        let response = router
            .oneshot(Request::builder().uri("/desconocida").body(Body::empty())?)
            .await?;

        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            response.headers().get(header::CONTENT_TYPE),
            Some(&header::HeaderValue::from_static("application/json"))
        );

        let body = to_bytes(response.into_body(), 4096).await?;
        let parsed: serde_json::Value = serde_json::from_slice(&body)?;
        assert_eq!(parsed["code"], "not_found");
        assert!(
            parsed["message"]
                .as_str()
                .is_some_and(|message| message.contains("recurso")),
            "el mensaje debe estar en español"
        );
        Ok(())
    }

    #[tokio::test]
    async fn la_normalizacion_del_405_conserva_allow() -> Result<(), Box<dyn Error>> {
        let router = axum::Router::new()
            .route("/solo-lectura", axum::routing::get(|| async { "ok" }))
            .layer(axum::middleware::from_fn(super::normalize));
        let response = router
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/solo-lectura")
                    .body(Body::empty())?,
            )
            .await?;

        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(
            response.headers().get(header::ALLOW),
            Some(&header::HeaderValue::from_static("GET,HEAD")),
            "el 405 normalizado debe conservar los métodos permitidos"
        );

        let body = to_bytes(response.into_body(), 4096).await?;
        let parsed: serde_json::Value = serde_json::from_slice(&body)?;
        assert_eq!(parsed["code"], "method_not_allowed");
        Ok(())
    }

    #[test]
    fn los_mensajes_no_exponen_detalle_tecnico() {
        for body in [
            ErrorBody::bad_request(),
            ErrorBody::payload_too_large(),
            ErrorBody::unsupported_media_type(),
            ErrorBody::invalid_body(),
            ErrorBody::not_found(),
            ErrorBody::method_not_allowed(),
            ErrorBody::rate_limited(),
            ErrorBody::internal(),
        ] {
            assert!(!body.message.contains("sqlx"));
            assert!(!body.message.contains("panic"));
            assert!(!body.message.contains("stack"));
            assert!(!body.message.is_empty());
        }
    }

    #[tokio::test]
    async fn la_normalizacion_del_400_usa_error_uniforme() -> Result<(), Box<dyn Error>> {
        let router = axum::Router::new()
            .route(
                "/mal",
                axum::routing::get(|| async { (StatusCode::BAD_REQUEST, "detalle técnico") }),
            )
            .layer(axum::middleware::from_fn(super::normalize));
        let response = router
            .oneshot(Request::builder().uri("/mal").body(Body::empty())?)
            .await?;

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_bytes(response.into_body(), 4096).await?;
        let parsed: serde_json::Value = serde_json::from_slice(&body)?;
        assert_eq!(parsed["code"], "bad_request");
        Ok(())
    }
}
