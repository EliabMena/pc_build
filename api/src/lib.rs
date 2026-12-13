//! Núcleo de la API de PC Builder.
//!
//! Incluye las migraciones del esquema (spec 1.4), el esqueleto del servicio
//! (spec 2.1): `GET /health` con el estado de PostgreSQL, errores uniformes,
//! contrato OpenAPI con documentación navegable, registro por petición y
//! límite de peticiones por origen; el catálogo (spec 2.2), las
//! configuraciones (spec 2.3), el validador de compatibilidad (spec 2.4), el
//! consumo con fuente recomendada (spec 2.5) y la carga del modelo de FPS
//! precalculado (spec 2.6) con su simulador (spec 2.7) y el costo-beneficio
//! (spec 2.8) y el dashboard con reportes (spec 2.9).

pub mod catalog;
pub mod compatibility;
pub mod config;
pub mod configurations;
pub mod docs;
pub mod error;
pub mod fps;
pub mod health;
pub mod migrations;
mod rate_limit;
pub mod reports;
mod request_log;
mod usage;
pub mod value;

pub use config::Config;
pub use migrations::MIGRATOR;

use std::sync::Arc;

use axum::{Router, routing::get};
use sqlx::PgPool;

use fps::FpsModel;

/// Estado compartido por los manejadores HTTP.
#[derive(Clone)]
pub struct AppState {
    db: PgPool,
    fps_model: Option<Arc<FpsModel>>,
}

impl AppState {
    /// Crea el estado compartido con el grupo de conexiones.
    pub fn new(db: PgPool) -> Self {
        Self {
            db,
            fps_model: None,
        }
    }

    /// Agrega el modelo de FPS cargado, si está configurado.
    pub fn with_fps_model(mut self, fps_model: Arc<FpsModel>) -> Self {
        self.fps_model = Some(fps_model);
        self
    }

    /// Grupo de conexiones a PostgreSQL.
    pub fn db(&self) -> &PgPool {
        &self.db
    }

    /// Modelo de FPS validado; `None` si no está configurado.
    pub fn fps_model(&self) -> Option<&FpsModel> {
        self.fps_model.as_deref()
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
    app_with_model(db, config, None)
}

/// Construye el enrutador con una configuración explícita y el modelo de FPS.
///
/// El límite de peticiones se aplica por origen; el registro por petición
/// queda por fuera para que también registre los rechazos del limitador.
pub fn app_with_model(
    db: PgPool,
    config: Config,
    fps_model: Option<Arc<FpsModel>>,
) -> Result<Router, config::ConfigError> {
    let router = Router::new()
        .route("/health", get(health::health))
        .merge(catalog::router())
        .merge(configurations::router())
        .merge(compatibility::router())
        .merge(fps::router())
        .merge(value::router())
        .merge(reports::router())
        .merge(docs::router::<AppState>())
        .fallback(error::not_found)
        .method_not_allowed_fallback(error::method_not_allowed);

    let router = rate_limit::apply(router, config)?;

    let state = match fps_model {
        Some(fps_model) => AppState::new(db).with_fps_model(fps_model),
        None => AppState::new(db),
    };

    Ok(router
        .layer(axum::middleware::from_fn(error::normalize))
        .layer(axum::middleware::from_fn(request_log::log))
        .with_state(state))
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
    async fn juegos_sin_base_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
        let router = app(pool_sin_base()?)?;
        let response = router.oneshot(request("/fps/games")?).await?;
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        let bytes = axum::body::to_bytes(response.into_body(), 1 << 20).await?;
        let body: serde_json::Value = serde_json::from_slice(&bytes)?;
        assert_eq!(body["code"], "internal_error");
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
