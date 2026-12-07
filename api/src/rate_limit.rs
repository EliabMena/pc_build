//! Límite de peticiones por origen (spec 2.1).
//!
//! Los rechazos usan el mismo cuerpo de error uniforme y se registran sin
//! identificar a la persona: solo el origen de red que usa el limitador.

use axum::{Router, http::StatusCode};
use tower_governor::{GovernorError, GovernorLayer, governor::GovernorConfigBuilder};

use crate::{config::Config, config::ConfigError, error};

/// Aplica el limitador por origen al enrutador.
///
/// El límite se toma de la configuración validada; una ráfaga o un intervalo
/// en cero se rechazan antes de llegar aquí.
pub fn apply<S>(router: Router<S>, config: Config) -> Result<Router<S>, ConfigError>
where
    S: Clone + Send + Sync + 'static,
{
    let governor = GovernorConfigBuilder::default()
        .per_second(config.rate_limit_period_seconds())
        .burst_size(config.rate_limit_burst())
        .finish()
        .ok_or(ConfigError::ZeroBurst)?;

    Ok(router.layer(GovernorLayer::new(governor).error_handler(rejection)))
}

/// Convierte el rechazo del limitador en el error uniforme en español.
fn rejection(error_value: GovernorError) -> axum::response::Response {
    match error_value {
        GovernorError::TooManyRequests { wait_time, headers } => {
            tracing::warn!(
                wait_time_seconds = wait_time,
                "límite de peticiones por origen alcanzado"
            );
            let mut response = error::response(
                error::ErrorBody::rate_limited(),
                StatusCode::TOO_MANY_REQUESTS,
            );
            if let Some(headers) = headers {
                response.headers_mut().extend(headers);
            }
            response
        }
        GovernorError::Other { code, msg, headers } => {
            tracing::error!(
                status = code.as_u16(),
                detail = msg.as_deref().unwrap_or("sin detalle"),
                "el limitador de peticiones falló"
            );
            let mut response = error::response(
                error::ErrorBody::internal(),
                StatusCode::INTERNAL_SERVER_ERROR,
            );
            if let Some(headers) = headers {
                response.headers_mut().extend(headers);
            }
            response
        }
        GovernorError::UnableToExtractKey => {
            tracing::error!("no se pudo identificar el origen de la petición");
            error::response(
                error::ErrorBody::internal(),
                StatusCode::INTERNAL_SERVER_ERROR,
            )
        }
    }
}
