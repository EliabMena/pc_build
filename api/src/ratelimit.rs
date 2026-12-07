//! Límite de peticiones por origen (spec 2.1).
//!
//! Se aplica con `tower_governor` sobre la IP del par (`ConnectInfo`), no sobre
//! cabeceras como `x-forwarded-for`, que cualquier cliente puede falsificar.
//! Detrás de un proxy de confianza el par es el proxy y el límite pasa a ser
//! global; ese caso requiere un extractor específico cuando exista despliegue.
//! Los topes se pueden ajustar con `RATE_LIMIT_PER_SECOND` (peticiones por
//! segundo) y `RATE_LIMIT_BURST`; cualquier valor inválido cae a los valores por
//! defecto.

use std::{env, time::Duration};

use axum::{
    Router,
    http::{HeaderValue, StatusCode, header::RETRY_AFTER},
    response::{IntoResponse, Response},
};
use tower_governor::{
    GovernorError, GovernorLayer, governor::GovernorConfigBuilder,
    key_extractor::PeerIpKeyExtractor,
};

use crate::error::ApiError;

/// Peticiones atendidas por segundo y por origen.
pub const DEFAULT_PER_SECOND: u64 = 20;
/// Ráfaga máxima por origen.
pub const DEFAULT_BURST_SIZE: u32 = 60;

const PER_SECOND_ENV: &str = "RATE_LIMIT_PER_SECOND";
const BURST_ENV: &str = "RATE_LIMIT_BURST";
/// Cada cuánto se descartan las claves que ya repusieron su cuota.
const CLEANUP_INTERVAL: Duration = Duration::from_secs(60);

/// Configuración del límite de peticiones por origen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RateLimit {
    per_second: u64,
    burst_size: u32,
}

impl Default for RateLimit {
    fn default() -> Self {
        Self {
            per_second: DEFAULT_PER_SECOND,
            burst_size: DEFAULT_BURST_SIZE,
        }
    }
}

impl RateLimit {
    /// Crea una configuración explícita.
    pub const fn new(per_second: u64, burst_size: u32) -> Self {
        Self {
            per_second,
            burst_size,
        }
    }

    /// Lee la configuración del entorno y descarta valores inválidos.
    pub fn from_env() -> Self {
        let mut limits = Self::default();

        if let Some(per_second) = positive_env(PER_SECOND_ENV) {
            limits.per_second = per_second;
        }
        if let Some(burst_size) =
            positive_env(BURST_ENV).and_then(|value| u32::try_from(value).ok())
        {
            limits.burst_size = burst_size;
        }

        limits
    }

    /// Peticiones atendidas por segundo.
    pub const fn per_second(&self) -> u64 {
        self.per_second
    }

    /// Ráfaga máxima por origen.
    pub const fn burst_size(&self) -> u32 {
        self.burst_size
    }

    /// Periodo tras el cual `tower_governor` repone una petición.
    ///
    /// El limitador repone una petición cada periodo, no `per_second` peticiones
    /// por segundo, así que el periodo es `1 / per_second`. Un valor imposible
    /// se satura en un nanosegundo para no desactivar el límite.
    fn period(&self) -> Duration {
        let nanos = 1_000_000_000 / self.per_second.max(1);
        Duration::from_nanos(nanos.max(1))
    }

    /// Aplica el límite al enrutador. Con valores inválidos no lo aplica y lo
    /// deja registrado en los logs.
    pub fn apply(self, router: Router) -> Router {
        if self.per_second == 0 || self.burst_size == 0 {
            tracing::error!(
                per_second = self.per_second,
                burst_size = self.burst_size,
                "límite de peticiones inválido: se omite"
            );
            return router;
        }

        let Some(config) = GovernorConfigBuilder::default()
            .period(self.period())
            .burst_size(self.burst_size)
            .key_extractor(PeerIpKeyExtractor)
            .finish()
        else {
            tracing::error!(
                per_second = self.per_second,
                burst_size = self.burst_size,
                "no se pudo configurar el límite de peticiones: se omite"
            );
            return router;
        };

        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            let limiter = config.limiter().clone();
            handle.spawn(async move {
                loop {
                    tokio::time::sleep(CLEANUP_INTERVAL).await;
                    limiter.retain_recent();
                }
            });
        } else {
            tracing::debug!("sin runtime de Tokio: no se programa la limpieza de claves");
        }

        router.layer(GovernorLayer::new(config).error_handler(rate_limit_response))
    }
}

fn positive_env(name: &str) -> Option<u64> {
    let value = env::var(name).ok()?;
    let value = value.trim().parse::<u64>().ok()?;
    (value > 0).then_some(value)
}

/// Cabecera no estándar que `tower_governor` publica junto a `retry-after`.
const RATELIMIT_AFTER: &str = "x-ratelimit-after";
/// Respuesta uniforme cuando se supera el límite o no se puede identificar el
/// origen. Conserva `retry-after` cuando el limitador lo entrega.
fn rate_limit_response(error: GovernorError) -> Response {
    match error {
        GovernorError::TooManyRequests { wait_time, headers } => {
            // tower_governor trunca la espera a segundos enteros, así que una
            // espera menor que un segundo llega como 0. `retry-after: 0` no es
            // un valor válido: se anuncia un mínimo de un segundo.
            let wait_time = wait_time.max(1);
            let mut response = ApiError::too_many_requests(wait_time).into_response();
            if let Some(headers) = headers {
                response.headers_mut().extend(headers);
            }
            // `x-ratelimit-after` llega con la espera sin normalizar; se iguala
            // a `retry-after` para que ambas cabeceras no se contradigan.
            response
                .headers_mut()
                .insert(RETRY_AFTER, HeaderValue::from(wait_time));
            response
                .headers_mut()
                .insert(RATELIMIT_AFTER, HeaderValue::from(wait_time));
            response
        }
        GovernorError::Other { code, msg, headers } => {
            tracing::warn!(
                detail = msg.unwrap_or_default(),
                "límite de peticiones: falló el extractor de origen"
            );
            let status = if code.is_success() {
                StatusCode::INTERNAL_SERVER_ERROR
            } else {
                code
            };
            let mut response = ApiError::new(
                status,
                "rate_limit_error",
                "No se pudo aplicar el límite de peticiones.",
            )
            .into_response();
            if let Some(headers) = headers {
                response.headers_mut().extend(headers);
            }
            response
        }
        GovernorError::UnableToExtractKey => {
            tracing::warn!("límite de peticiones: no se pudo identificar el origen");
            ApiError::internal("límite de peticiones: no se pudo identificar el origen")
                .into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{DEFAULT_BURST_SIZE, DEFAULT_PER_SECOND, RateLimit, rate_limit_response};
    use axum::{body::to_bytes, http::StatusCode};
    use std::time::Duration;
    use tower_governor::GovernorError;

    #[test]
    fn el_valor_por_defecto_es_positivo() {
        let limits = RateLimit::default();
        assert_eq!(limits.per_second(), DEFAULT_PER_SECOND);
        assert_eq!(limits.burst_size(), DEFAULT_BURST_SIZE);
    }

    #[test]
    fn la_tasa_se_traduce_a_un_periodo_por_peticion() {
        assert_eq!(
            RateLimit::new(1, 1).period(),
            Duration::from_secs(1),
            "1 petición/s repone una petición cada segundo"
        );
        assert_eq!(
            RateLimit::new(2, 1).period(),
            Duration::from_millis(500),
            "2 peticiones/s reponen una cada 500 ms"
        );
        assert_eq!(
            RateLimit::new(DEFAULT_PER_SECOND, DEFAULT_BURST_SIZE).period(),
            Duration::from_millis(50),
            "la tasa por defecto repone 20 peticiones por segundo"
        );
    }

    #[tokio::test]
    async fn el_retry_after_nunca_es_cero() {
        let mut headers = axum::http::HeaderMap::new();
        headers.insert("retry-after", axum::http::HeaderValue::from_static("0"));
        headers.insert(
            "x-ratelimit-after",
            axum::http::HeaderValue::from_static("0"),
        );
        let error = GovernorError::TooManyRequests {
            wait_time: 0,
            headers: Some(headers),
        };
        let response = rate_limit_response(error);

        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            response
                .headers()
                .get("retry-after")
                .and_then(|value| value.to_str().ok()),
            Some("1"),
            "una espera truncada a 0 se anuncia como 1 segundo"
        );
        assert_eq!(
            response
                .headers()
                .get("x-ratelimit-after")
                .and_then(|value| value.to_str().ok()),
            Some("1"),
            "x-ratelimit-after no puede contradecir a retry-after"
        );
        let body = to_bytes(response.into_body(), 1024).await;
        let body = body
            .ok()
            .and_then(|bytes| serde_json::from_slice::<crate::error::ErrorBody>(&bytes).ok());
        assert_eq!(
            body,
            Some(crate::error::ErrorBody {
                code: "too_many_requests".to_owned(),
                message: "Demasiadas solicitudes. Intenta de nuevo en 1 segundo.".to_owned(),
            })
        );
    }

    #[tokio::test]
    async fn el_error_del_limite_es_uniforme_y_conserva_retry_after() {
        let mut headers = axum::http::HeaderMap::new();
        headers.insert("retry-after", axum::http::HeaderValue::from_static("3"));
        headers.insert(
            "x-ratelimit-after",
            axum::http::HeaderValue::from_static("3"),
        );
        let error = GovernorError::TooManyRequests {
            wait_time: 3,
            headers: Some(headers),
        };
        let response = rate_limit_response(error);

        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            response
                .headers()
                .get("retry-after")
                .and_then(|value| value.to_str().ok()),
            Some("3")
        );
        assert_eq!(
            response
                .headers()
                .get("x-ratelimit-after")
                .and_then(|value| value.to_str().ok()),
            Some("3"),
            "ambas cabeceras deben anunciar la misma espera"
        );
        let body = to_bytes(response.into_body(), 1024).await;
        let body = body
            .ok()
            .and_then(|bytes| serde_json::from_slice::<crate::error::ErrorBody>(&bytes).ok());
        assert_eq!(
            body,
            Some(crate::error::ErrorBody {
                code: "too_many_requests".to_owned(),
                message: "Demasiadas solicitudes. Intenta de nuevo en 3 segundos.".to_owned(),
            })
        );
    }
}
