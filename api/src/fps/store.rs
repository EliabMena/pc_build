//! Consultas del simulador de FPS (spec 2.7).
//!
//! Solo lee PostgreSQL: las piezas del catálogo y los registros directos de
//! `fps_benchmarks` (spec 1.6). Los parámetros del modelo vienen del artefacto
//! cargado por el spec 2.6. Ningún dato de piezas queda en el código.

use std::{collections::BTreeMap, fmt};

use sqlx::{PgPool, Row};

use crate::catalog::Category;
use crate::configurations::NewLine;

use super::simulation::{DirectObservation, Hardware, HardwarePart, SimulationParams};

/// Falla al cargar datos para el simulador.
#[derive(Debug)]
pub(crate) enum StoreError {
    /// PostgreSQL no respondió o devolvió un dato inesperado.
    Sqlx(sqlx::Error),
    /// La base trae una categoría que el código no conoce.
    UnknownCategory(String),
    /// La petición es inválida contra los datos del catálogo.
    Invalid {
        code: &'static str,
        message: &'static str,
    },
}

impl fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlx(failure) => write!(formatter, "error de PostgreSQL: {failure}"),
            Self::UnknownCategory(code) => {
                write!(formatter, "categoría desconocida en la base: {code}")
            }
            Self::Invalid { code, .. } => write!(formatter, "petición inválida: {code}"),
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Sqlx(failure) => Some(failure),
            Self::UnknownCategory(_) | Self::Invalid { .. } => None,
        }
    }
}

impl From<sqlx::Error> for StoreError {
    fn from(failure: sqlx::Error) -> Self {
        Self::Sqlx(failure)
    }
}

/// Conserva los nombres originales del catálogo y los ordena en PostgreSQL.
pub(super) async fn list_games(db: &PgPool) -> Result<Vec<String>, StoreError> {
    Ok(sqlx::query_scalar("SELECT name FROM games ORDER BY name")
        .fetch_all(db)
        .await?)
}

/// Carga la CPU y la GPU de la configuración. Valida existencia y categoría.
pub(super) async fn load_hardware(db: &PgPool, lines: &[NewLine]) -> Result<Hardware, StoreError> {
    let mut hardware = Hardware::default();
    if lines.is_empty() {
        return Ok(hardware);
    }

    let ids: Vec<i64> = lines.iter().map(|line| line.component_id).collect();
    let rows = sqlx::query("SELECT id, category, name FROM components WHERE id = ANY($1)")
        .bind(&ids)
        .fetch_all(db)
        .await?;

    let mut by_id = BTreeMap::new();
    for row in &rows {
        let code: String = row.try_get("category")?;
        let category =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        by_id.insert(row.try_get::<i64, _>("id")?, (category, row));
    }

    for line in lines {
        let Some((category, row)) = by_id.get(&line.component_id) else {
            return Err(StoreError::Invalid {
                code: "unknown_component",
                message: "La pieza indicada no existe en el catálogo.",
            });
        };
        if *category != line.category {
            return Err(StoreError::Invalid {
                code: "component_category_mismatch",
                message: "La pieza no pertenece a la categoría indicada.",
            });
        }
        let part = HardwarePart {
            id: line.component_id,
            name: row.try_get("name")?,
        };
        match line.category {
            Category::Cpu => hardware.cpu = Some(part),
            Category::Gpu => hardware.gpu = Some(part),
            _ => {}
        }
    }

    Ok(hardware)
}

/// Registros directos no sospechosos para los juegos, resolución y calidad.
pub(super) async fn direct_observations(
    db: &PgPool,
    params: &SimulationParams,
) -> Result<Vec<DirectObservation>, StoreError> {
    let games: Vec<String> = params.games.iter().map(|game| game.key.clone()).collect();
    let rows = sqlx::query(
        "SELECT b.gpu_id, b.cpu_id, lower(g.name) AS game_key, \
         b.fps_min::double precision AS fps_min, \
         b.fps_max::double precision AS fps_max, b.measurement_type \
         FROM fps_benchmarks b \
         JOIN games g ON g.id = b.game_id \
         WHERE NOT b.is_suspicious \
           AND lower(g.name) = ANY($1) \
           AND b.resolution = $2 \
           AND b.quality = $3",
    )
    .bind(&games)
    .bind(&params.resolution)
    .bind(params.quality.as_str())
    .fetch_all(db)
    .await?;

    let mut observations = Vec::with_capacity(rows.len());
    for row in &rows {
        let measurement_type: String = row.try_get("measurement_type")?;
        observations.push(DirectObservation {
            gpu_id: row.try_get("gpu_id")?,
            cpu_id: row.try_get("cpu_id")?,
            game_key: row.try_get("game_key")?,
            fps_min: row.try_get("fps_min")?,
            fps_max: row.try_get("fps_max")?,
            measured: measurement_type == "measured",
        });
    }
    Ok(observations)
}
