//! Límite de peticiones por origen (spec 2.1).
//!
//! Los rechazos usan el mismo cuerpo de error uniforme y se registran sin
//! identificar a la persona: solo el origen de red que usa el limitador.
//! La dependencia se compila sin la feature `tracing` de `tower_governor`
//! justamente para que la librería no escriba la IP del origen en los logs
//! cuando se rechaza una petición.

use std::time::Duration;

use axum::{Router, http::StatusCode};
use tower_governor::{GovernorError, GovernorLayer, governor::GovernorConfigBuilder};

use crate::{config::Config, config::ConfigError, error};

/// Cada cuánto se olvidan los orígenes sin actividad reciente.
///
/// El estado del limitador es un mapa con una entrada por origen; sin esta
/// limpieza el mapa crecería sin límite mientras el servicio siga en marcha.
const CLEANUP_INTERVAL: Duration = Duration::from_secs(60);

/// Aplica el limitador por origen al enrutador.
///
/// El límite se toma de la configuración validada; una ráfaga o un intervalo
/// en cero se rechazan antes de llegar aquí. El estado de los orígenes
/// inactivos se poda en una tarea de fondo que no registra sus direcciones.
pub fn apply<S>(router: Router<S>, config: Config) -> Result<Router<S>, ConfigError>
where
    S: Clone + Send + Sync + 'static,
{
    let governor = GovernorConfigBuilder::default()
        .per_second(config.rate_limit_period_seconds())
        .burst_size(config.rate_limit_burst())
        .finish()
        .ok_or(ConfigError::ZeroBurst)?;

    let limiter = governor.limiter().clone();
    spawn_cleanup(move || {
        limiter.retain_recent();
        tracing::debug!(
            origenes_activos = limiter.len(),
            "estado del límite de peticiones depurado"
        );
    });

    Ok(router.layer(GovernorLayer::new(governor).error_handler(rejection)))
}

/// Ejecuta la limpieza periódica del limitador.
///
/// Si no hay un runtime de Tokio activo (por ejemplo al construir el
/// enrutador fuera del servicio) la limpieza se omite sin romper el arranque.
fn spawn_cleanup<F>(mut cleanup: F)
where
    F: FnMut() + Send + 'static,
{
    let Ok(runtime) = tokio::runtime::Handle::try_current() else {
        return;
    };

    runtime.spawn(async move {
        let mut ticker = tokio::time::interval(CLEANUP_INTERVAL);
        ticker.tick().await;
        loop {
            ticker.tick().await;
            cleanup();
        }
    });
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

#[cfg(test)]
mod tests {
    use std::{
        error::Error,
        net::{IpAddr, Ipv4Addr},
        time::Duration,
    };

    use tower_governor::governor::GovernorConfigBuilder;

    #[tokio::test]
    async fn la_limpieza_olvida_origenes_inactivos() -> Result<(), Box<dyn Error>> {
        let governor = GovernorConfigBuilder::default()
            .per_millisecond(1)
            .burst_size(1)
            .finish()
            .ok_or("la configuración del limitador debe ser válida")?;
        let limiter = governor.limiter().clone();
        limiter
            .check_key(&IpAddr::V4(Ipv4Addr::LOCALHOST))
            .map_err(|_| "el primer chequeo de un origen debe permitirse")?;
        assert_eq!(limiter.len(), 1);

        tokio::time::sleep(Duration::from_millis(50)).await;
        limiter.retain_recent();

        assert_eq!(
            limiter.len(),
            0,
            "un origen sin actividad debe dejar de ocupar espacio"
        );
        Ok(())
    }
}
