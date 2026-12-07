//! Registro por petición (spec 2.1): ruta, tiempo y resultado.
//!
//! Nunca se registran parámetros de consulta, cabeceras ni direcciones, para
//! no guardar datos personales.

use std::time::Instant;

use axum::{extract::Request, middleware::Next, response::Response};

/// Registra cada petición atendida, incluidos los rechazos del limitador.
pub async fn log(request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let started = Instant::now();

    let response = next.run(request).await;

    let status = response.status();
    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

    if status.is_server_error() {
        tracing::error!(
            method = %method,
            path,
            status = status.as_u16(),
            duration_ms,
            "petición fallida"
        );
    } else if status.is_client_error() {
        tracing::warn!(
            method = %method,
            path,
            status = status.as_u16(),
            duration_ms,
            "petición rechazada"
        );
    } else {
        tracing::info!(
            method = %method,
            path,
            status = status.as_u16(),
            duration_ms,
            "petición atendida"
        );
    }

    response
}
