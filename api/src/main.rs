use std::{env, net::SocketAddr, process::ExitCode, sync::Arc, time::Duration};

use pc_builder_api::{Config, MIGRATOR, app_with_model, fps};
use sqlx::postgres::PgPoolOptions;
use tokio::net::TcpListener;
use tracing::{error, info};
use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};

const DEFAULT_PORT: u16 = 8080;

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .with(tracing_subscriber::fmt::layer())
        .init();

    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(failure) => {
            error!(%failure, "la API se detuvo");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    let database_url = env::var("DATABASE_URL").map_err(|_| "falta la variable DATABASE_URL")?;
    let port = match env::var("API_PORT") {
        Ok(value) => value.parse()?,
        Err(_) => DEFAULT_PORT,
    };
    let address = SocketAddr::from(([0, 0, 0, 0], port));
    let config = Config::from_env()?;
    let fps_model = fps::load_from_env()?;
    match &fps_model {
        Some(model) => info!(
            version = model.artifact_version(),
            celdas = model.cells().len(),
            "modelo de FPS cargado"
        ),
        None => info!("modelo de FPS no configurado; la API arranca sin estimaciones"),
    }

    let db = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(3))
        .connect(&database_url)
        .await?;

    MIGRATOR.run(&db).await?;
    info!("migraciones aplicadas");

    let listener = TcpListener::bind(address).await?;
    info!(%address, "API escuchando");

    axum::serve(
        listener,
        app_with_model(db, config, fps_model.map(Arc::new))?
            .into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await?;

    Ok(())
}

async fn shutdown_signal() {
    match tokio::signal::ctrl_c().await {
        Ok(()) => info!("señal de apagado recibida"),
        Err(failure) => error!(%failure, "no se pudo escuchar la señal de apagado"),
    }
}
