//! Consultas del dashboard agregado (spec 2.9).
//!
//! Solo lee PostgreSQL: agrega `usage_events` y resuelve el nombre actual de
//! las piezas en el catálogo. No guarda resultados ni toca configuraciones.

use std::{collections::BTreeMap, fmt};

use sqlx::{PgPool, Row};

use crate::{
    catalog::Category,
    compatibility::is_canonical_code,
    usage::{COMPATIBILITY_ERROR, COMPONENT_SELECTED, FPS_ESTIMATE},
};

use super::model::{
    BUDGET_BANDS, BudgetRangeCount, CompatibilityErrorCount, DASHBOARD_TOP, DashboardReport,
    DataCoverage, GameQueryCount, SelectedComponent,
};

/// Máximo de elementos por lista, ya convertido para truncar en memoria.
const TOP: usize = DASHBOARD_TOP as usize;

/// Falla al agregar los eventos de uso.
#[derive(Debug)]
pub(super) enum StoreError {
    /// PostgreSQL no respondió o devolvió un dato inesperado.
    Sqlx(sqlx::Error),
}

impl fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlx(failure) => write!(formatter, "error de PostgreSQL: {failure}"),
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Sqlx(failure) => Some(failure),
        }
    }
}

impl From<sqlx::Error> for StoreError {
    fn from(failure: sqlx::Error) -> Self {
        Self::Sqlx(failure)
    }
}

/// Arma el dashboard con una consulta por bloque agregado.
pub(super) async fn dashboard(db: &PgPool) -> Result<DashboardReport, StoreError> {
    let most_selected_components = selected_components(db).await?;
    let compatibility_errors = compatibility_errors(db).await?;
    let budget_ranges = budget_ranges(db).await?;
    let most_queried_games = game_queries(db).await?;
    let data_coverage = data_coverage(db).await?;

    let without_events = most_selected_components.is_empty()
        && compatibility_errors.is_empty()
        && most_queried_games.is_empty()
        && data_coverage.total == 0
        && budget_ranges.iter().all(|band| band.configurations == 0);

    let mut notes = vec![
        "El panel solo muestra datos agregados y anónimos: no incluye datos personales.".to_owned(),
        "Los presupuestos usan el precio de referencia en USD del dataset.".to_owned(),
        format!("Cada lista muestra como máximo {DASHBOARD_TOP} elementos."),
    ];
    if without_events {
        notes.push("Todavía no hay eventos de uso registrados.".to_owned());
    }

    Ok(DashboardReport {
        most_selected_components,
        compatibility_errors,
        budget_ranges,
        most_queried_games,
        data_coverage,
        notes,
    })
}

/// Piezas más elegidas al guardar configuraciones.
///
/// Se agrupa sin límite y se descartan las categorías que no pertenecen al
/// catálogo antes de recortar el TOP 10: un valor heredado no puede desplazar
/// a una categoría válida.
async fn selected_components(db: &PgPool) -> Result<Vec<SelectedComponent>, StoreError> {
    let rows = sqlx::query(
        "SELECT e.payload->>'category' AS category, \
                (e.payload->>'component_id')::bigint AS component_id, \
                c.name AS name, \
                count(*) AS selections \
         FROM usage_events e \
         LEFT JOIN components c \
           ON c.id = CASE \
                WHEN (e.payload->>'component_id') ~ '^[0-9]{1,18}$' \
                THEN (e.payload->>'component_id')::bigint \
              END \
         WHERE e.event_type = $1 \
           AND e.payload ? 'category' \
           AND (e.payload->>'component_id') ~ '^[0-9]{1,18}$' \
         GROUP BY 1, 2, 3 \
         ORDER BY selections DESC, component_id ASC",
    )
    .bind(COMPONENT_SELECTED)
    .fetch_all(db)
    .await?;

    let mut components = Vec::with_capacity(rows.len().min(TOP));
    for row in &rows {
        let code: String = row.try_get("category")?;
        let Some(category) = Category::from_code(&code) else {
            tracing::debug!("se omite una categoría desconocida en los eventos de uso");
            continue;
        };
        components.push(SelectedComponent {
            category,
            component_id: row.try_get("component_id")?,
            name: row.try_get("name")?,
            selections: row.try_get("selections")?,
        });
        if components.len() == TOP {
            break;
        }
    }
    Ok(components)
}

/// Reglas de compatibilidad que fallaron con gravedad de error.
///
/// Solo se publica un par `(regla, código)` que emita el validador de
/// compatibilidad. Un evento heredado con texto libre nunca se imprime ni se
/// cuenta, aunque su forma parezca un identificador.
async fn compatibility_errors(db: &PgPool) -> Result<Vec<CompatibilityErrorCount>, StoreError> {
    let rows = sqlx::query(
        "SELECT (e.payload->>'rule')::smallint AS rule, \
                e.payload->>'code' AS code, \
                count(*) AS occurrences \
         FROM usage_events e \
         WHERE e.event_type = $1 \
           AND (e.payload->>'rule') ~ '^[0-9]{1,3}$' \
           AND e.payload ? 'code' \
         GROUP BY 1, 2 \
         ORDER BY occurrences DESC, rule ASC, code ASC",
    )
    .bind(COMPATIBILITY_ERROR)
    .fetch_all(db)
    .await?;

    let mut errors = Vec::with_capacity(rows.len().min(TOP));
    for row in &rows {
        let rule: i16 = row.try_get("rule")?;
        let Ok(rule) = u8::try_from(rule) else {
            continue;
        };
        let code: String = row.try_get("code")?;
        if !is_canonical_code(rule, &code) {
            tracing::debug!("se omite un error de compatibilidad con un par no canónico");
            continue;
        }
        errors.push(CompatibilityErrorCount {
            rule,
            code,
            occurrences: row.try_get("occurrences")?,
        });
        if errors.len() == TOP {
            break;
        }
    }
    Ok(errors)
}

/// Distribución de presupuestos observados por banda.
///
/// Un presupuesto heredado con más de 15 dígitos enteros o decimales se
/// descarta antes del cast a `double precision`: así el valor siempre cabe sin
/// desbordar por arriba (overflow) ni por abajo (underflow, como un decimal con
/// cientos de ceros). Se omite sin contarlo en ninguna banda ni escribirlo en
/// los logs.
async fn budget_ranges(db: &PgPool) -> Result<Vec<BudgetRangeCount>, StoreError> {
    let thresholds: Vec<f64> = BUDGET_BANDS
        .iter()
        .filter_map(|band| band.max_price)
        .collect();
    let rows = sqlx::query(
        "SELECT width_bucket((e.payload->>'total_price')::double precision, $1) AS bucket, \
                count(*) AS configurations \
         FROM usage_events e \
         WHERE e.event_type = $2 \
           AND e.payload ? 'total_price' \
           AND (e.payload->>'total_price') ~ '^[0-9]{1,15}(\\.[0-9]{1,15})?$' \
         GROUP BY 1",
    )
    .bind(&thresholds)
    .bind(crate::usage::BUDGET_OBSERVED)
    .fetch_all(db)
    .await?;

    let mut counts = BTreeMap::new();
    for row in &rows {
        counts.insert(
            row.try_get::<i32, _>("bucket")?,
            row.try_get::<i64, _>("configurations")?,
        );
    }

    Ok(BUDGET_BANDS
        .iter()
        .enumerate()
        .map(|(index, band)| BudgetRangeCount {
            label: band.label.to_owned(),
            min_price: band.min_price,
            max_price: band.max_price,
            configurations: i32::try_from(index)
                .ok()
                .and_then(|index| counts.get(&index).copied())
                .unwrap_or(0),
        })
        .collect())
}

/// Juegos más consultados en el simulador de FPS.
///
/// El nombre se resuelve contra `games`: los eventos heredados con texto libre
/// no aparecen aunque su carga tenga datos personales.
async fn game_queries(db: &PgPool) -> Result<Vec<GameQueryCount>, StoreError> {
    let rows = sqlx::query(
        "SELECT g.name AS game, count(*) AS queries \
         FROM usage_events e \
         JOIN games g ON lower(g.name) = lower(e.payload->>'game') \
         WHERE e.event_type = $1 \
         GROUP BY g.name \
         ORDER BY queries DESC, game ASC \
         LIMIT $2",
    )
    .bind(FPS_ESTIMATE)
    .bind(DASHBOARD_TOP)
    .fetch_all(db)
    .await?;

    let mut games = Vec::with_capacity(rows.len());
    for row in &rows {
        games.push(GameQueryCount {
            game: row.try_get("game")?,
            queries: row.try_get("queries")?,
        });
    }
    Ok(games)
}

/// Cobertura de los FPS consultados según su origen.
async fn data_coverage(db: &PgPool) -> Result<DataCoverage, StoreError> {
    let rows = sqlx::query(
        "SELECT e.payload->>'origin' AS origin, count(*) AS occurrences \
         FROM usage_events e \
         WHERE e.event_type = $1 AND e.payload ? 'origin' \
         GROUP BY 1",
    )
    .bind(FPS_ESTIMATE)
    .fetch_all(db)
    .await?;

    let mut coverage = DataCoverage::default();
    for row in &rows {
        let origin: String = row.try_get("origin")?;
        let occurrences: i64 = row.try_get("occurrences")?;
        match origin.as_str() {
            "direct" => coverage.direct += occurrences,
            "estimated" => coverage.estimated += occurrences,
            "extrapolated" => coverage.extrapolated += occurrences,
            "insufficient" => coverage.insufficient += occurrences,
            _ => {
                tracing::debug!(
                    occurrences,
                    "se omite un origen desconocido en los eventos de uso"
                );
            }
        }
    }
    Ok(coverage.with_total())
}
