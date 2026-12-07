//! Núcleo de la API de PC Builder.
//!
//! Incluye las migraciones del esquema (spec 1.4), el esqueleto del servicio
//! (spec 2.1): `GET /health` con el estado de PostgreSQL, errores uniformes,
//! contrato OpenAPI con documentación navegable, registro por petición y
//! límite de peticiones por origen; el catálogo (spec 2.2), las
//! configuraciones (spec 2.3), el validador de compatibilidad (spec 2.4) y el
//! consumo con fuente recomendada (spec 2.5).

pub mod catalog;
pub mod compatibility;
pub mod config;
pub mod configurations;
pub mod docs;
pub mod error;
pub mod health;
pub mod migrations;
mod rate_limit;
mod request_log;

pub use config::Config;
pub use migrations::MIGRATOR;

use axum::{Router, routing::get};
use sqlx::PgPool;

/// Estado compartido por los manejadores HTTP.
#[derive(Clone)]
pub struct AppState {
    db: PgPool,
}

impl AppState {
    /// Crea el estado compartido con el grupo de conexiones.
    pub fn new(db: PgPool) -> Self {
        Self { db }
    }

    /// Grupo de conexiones a PostgreSQL.
    pub fn db(&self) -> &PgPool {
        &self.db
    }
}

/// Construye el enrutador con la configuración por defecto.
pub fn app(db: PgPool) -> Result<Router, config::ConfigError> {
    app_with(db, Config::default())
}

/// Construye el enrutador con una configuración explícita.
///
/// El límite de peticiones se aplica por origen; el registro por petición
/// queda por fuera para que también registre los rechazos del limitador.
pub fn app_with(db: PgPool, config: Config) -> Result<Router, config::ConfigError> {
    let router = Router::new()
        .route("/health", get(health::health))
        .merge(catalog::router())
        .merge(configurations::router())
        .merge(compatibility::router())
        .merge(docs::router::<AppState>())
        .fallback(error::not_found)
        .method_not_allowed_fallback(error::method_not_allowed);

    let router = rate_limit::apply(router, config)?;

    Ok(router
        .layer(axum::middleware::from_fn(error::normalize))
        .layer(axum::middleware::from_fn(request_log::log))
        .with_state(AppState::new(db)))
}

#[cfg(test)]
mod tests {
    use std::{
        error::Error,
        net::{IpAddr, Ipv4Addr, SocketAddr},
    };

    use axum::{
        body::Body,
        extract::ConnectInfo,
        http::{Request, StatusCode},
    };
    use sqlx::postgres::PgPoolOptions;
    use tower::ServiceExt;

    use super::{Config, app};

    const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 40000);

    fn pool_sin_base() -> Result<sqlx::PgPool, sqlx::Error> {
        PgPoolOptions::new()
            .max_connections(1)
            .acquire_timeout(std::time::Duration::from_secs(1))
            .connect_lazy("postgres://pc_builder:pc_builder@127.0.0.1:1/pc_builder_pruebas")
    }

    fn request(uri: &str) -> Result<Request<Body>, axum::http::Error> {
        let mut request = Request::builder().uri(uri).body(Body::empty())?;
        request.extensions_mut().insert(ConnectInfo(PEER));
        Ok(request)
    }

    #[tokio::test]
    async fn el_enrutador_responde_a_health_sin_base() -> Result<(), Box<dyn Error>> {
        let router = app(pool_sin_base()?)?;
        let response = router.oneshot(request("/health")?).await?;

        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        Ok(())
    }

    #[tokio::test]
    async fn la_configuracion_por_defecto_es_valida() -> Result<(), Box<dyn Error>> {
        let router = app(pool_sin_base()?)?;
        let response = router.oneshot(request("/api-docs/openapi.json")?).await?;

        assert_eq!(response.status(), StatusCode::OK);
        assert!(Config::default().rate_limit_burst() > 0);
        Ok(())
    }
}
