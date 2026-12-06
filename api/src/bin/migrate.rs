//! Aplica o revierte las migraciones versionadas de la base de datos (spec 1.4).
//!
//! Uso:
//! - `cargo run --bin migrate -- up`
//! - `cargo run --bin migrate -- down [version]`
//!
//! `down` revierte todas las migraciones con versión mayor que la indicada;
//! sin versión, revierte todo. Para deshacer un solo paso: `down <anterior>`.

use std::{env, process::ExitCode};

use pc_builder_api::MIGRATOR;
use sqlx::postgres::PgPoolOptions;

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error de migración: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    let database_url = env::var("DATABASE_URL").map_err(|_| "falta la variable DATABASE_URL")?;
    let command = env::args().nth(1).unwrap_or_else(|| "up".to_owned());
    let target = env::args()
        .nth(2)
        .map(|value| value.parse::<i64>())
        .transpose()?
        .unwrap_or(0);

    let db = PgPoolOptions::new()
        .max_connections(1)
        .connect(&database_url)
        .await?;

    match command.as_str() {
        "up" => {
            MIGRATOR.run(&db).await?;
            println!("migraciones aplicadas");
        }
        "down" => {
            MIGRATOR.undo(&db, target).await?;
            println!("migraciones revertidas hasta la versión {target}");
        }
        other => {
            eprintln!("comando desconocido: {other}. Usa `up` o `down [version]`");
            return Err("comando de migración inválido".into());
        }
    }

    Ok(())
}
