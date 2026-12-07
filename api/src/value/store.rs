//! Consultas del costo-beneficio (spec 2.8).
//!
//! Solo lee PostgreSQL: precios de referencia y alternativas del catálogo.
//! Los puntajes de rendimiento vienen del modelo de FPS cargado (spec 2.6).

use std::fmt;

use sqlx::{PgPool, Row};

use crate::catalog::Category;
use crate::configurations::NewLine;

use super::analysis::PricedComponent;

/// Falla al cargar datos para el costo-beneficio.
#[derive(Debug)]
pub(super) enum StoreError {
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

/// Pieza candidata con precio de referencia.
#[derive(Debug, Clone)]
pub(super) struct PriceCandidate {
    pub(super) component_id: i64,
    pub(super) name: String,
    pub(super) reference_price: f64,
}

/// Carga las piezas de la configuración con su precio de referencia.
pub(super) async fn priced_components(
    db: &PgPool,
    lines: &[NewLine],
) -> Result<Vec<PricedComponent>, StoreError> {
    if lines.is_empty() {
        return Ok(Vec::new());
    }

    let ids: Vec<i64> = lines.iter().map(|line| line.component_id).collect();
    let rows = sqlx::query(
        "SELECT id, category, name, reference_price::double precision AS reference_price \
         FROM components WHERE id = ANY($1)",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;

    let mut by_id = std::collections::BTreeMap::new();
    for row in &rows {
        by_id.insert(row.try_get::<i64, _>("id")?, row);
    }

    let mut priced = Vec::with_capacity(lines.len());
    for line in lines {
        let Some(row) = by_id.get(&line.component_id) else {
            return Err(StoreError::Invalid {
                code: "unknown_component",
                message: "La pieza indicada no existe en el catálogo.",
            });
        };
        let code: String = row.try_get("category")?;
        let category =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        if category != line.category {
            return Err(StoreError::Invalid {
                code: "component_category_mismatch",
                message: "La pieza no pertenece a la categoría indicada.",
            });
        }
        priced.push(PricedComponent {
            category,
            component_id: line.component_id,
            name: row.try_get("name")?,
            reference_price: row.try_get("reference_price")?,
            quantity: line.quantity,
        });
    }

    Ok(priced)
}

/// Alternativas de una categoría que tienen precio de referencia.
pub(super) async fn candidates(
    db: &PgPool,
    category: Category,
) -> Result<Vec<PriceCandidate>, StoreError> {
    let rows = sqlx::query(
        "SELECT id, name, reference_price::double precision AS reference_price \
         FROM components \
         WHERE category = $1 AND reference_price IS NOT NULL \
         ORDER BY reference_price ASC, id ASC",
    )
    .bind(category.as_str())
    .fetch_all(db)
    .await?;

    let mut candidates = Vec::with_capacity(rows.len());
    for row in &rows {
        candidates.push(PriceCandidate {
            component_id: row.try_get("id")?,
            name: row.try_get("name")?,
            reference_price: row.try_get("reference_price")?,
        });
    }
    Ok(candidates)
}
