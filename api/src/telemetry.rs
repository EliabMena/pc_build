//! Registro de una línea por petición (spec 2.1).
//!
//! Se registran método, ruta, resultado y duración. Nunca se registran la
//! cadena de consulta, cabeceras, cuerpo ni direcciones IP: pueden contener
//! datos personales.

use std::time::Instant;

use axum::{extract::Request, middleware::Next, response::Response};

/// Middleware que deja un log por petición con ruta, tiempo y resultado.
pub async fn log_request(request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let started = Instant::now();

    let response = next.run(request).await;

    let status = response.status();
    let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

    tracing::info!(
        method = %method,
        path = %path,
        status = status.as_u16(),
        elapsed_ms,
        "petición atendida"
    );

    response
}
