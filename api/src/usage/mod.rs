//! Registro de eventos de uso anónimos para el dashboard (spec 2.9).
//!
//! Solo se guardan el tipo de evento y una carga agregable: categoría y pieza,
//! regla incumplida, total de presupuesto o juego y origen del FPS. Nunca se
//! registran datos personales, direcciones IP, agentes de usuario ni el enlace
//! de la configuración. Los juegos se guardan con el nombre canónico del
//! catálogo en PostgreSQL; el texto libre del cliente no se persiste. Un fallo
//! al registrar es auxiliar para las estadísticas: se anota en los logs y no
//! interrumpe la respuesta principal.

use std::collections::HashMap;

use serde_json::{Value, json};
use sqlx::{PgPool, Row};

use crate::{
    compatibility::{CompatibilityReport, Severity},
    configurations::Configuration,
    fps::SimulationReport,
};

/// Tipo de evento: una pieza elegida al guardar una configuración.
pub(crate) const COMPONENT_SELECTED: &str = "component_selected";
/// Tipo de evento: una regla de compatibilidad incumplida con gravedad de error.
pub(crate) const COMPATIBILITY_ERROR: &str = "compatibility_error";
/// Tipo de evento: el total de una configuración guardada con precio conocido.
pub(crate) const BUDGET_OBSERVED: &str = "budget_observed";
/// Tipo de evento: los FPS consultados de un juego, con su origen.
pub(crate) const FPS_ESTIMATE: &str = "fps_estimate";

/// Guarda un evento anónimo; un fallo solo se registra en los logs.
pub(crate) async fn record(db: &PgPool, event_type: &'static str, payload: Value) {
    let result = sqlx::query("INSERT INTO usage_events (event_type, payload) VALUES ($1, $2)")
        .bind(event_type)
        .bind(payload)
        .execute(db)
        .await;

    if let Err(failure) = result {
        tracing::warn!(
            error = %failure,
            event = event_type,
            "no se pudo registrar el evento de uso"
        );
    }
}

/// Registra las piezas elegidas y el presupuesto de una configuración guardada.
pub(crate) async fn record_configuration(db: &PgPool, configuration: &Configuration) {
    for line in &configuration.components {
        record(
            db,
            COMPONENT_SELECTED,
            json!({
                "category": line.category.as_str(),
                "component_id": line.component.id,
            }),
        )
        .await;
    }

    if let Some(total) = configuration.summary.total_price
        && !configuration.components.is_empty()
        && total > 0.0
    {
        record(db, BUDGET_OBSERVED, json!({ "total_price": total })).await;
    }
}

/// Registra cada regla incumplida con gravedad de error.
pub(crate) async fn record_compatibility(db: &PgPool, report: &CompatibilityReport) {
    for payload in error_payloads(report) {
        record(db, COMPATIBILITY_ERROR, payload).await;
    }
}

/// Cargas agregables de los resultados con gravedad de error.
fn error_payloads(report: &CompatibilityReport) -> Vec<Value> {
    report
        .results
        .iter()
        .filter(|result| result.severity == Severity::Error)
        .map(|result| {
            json!({
                "rule": result.rule,
                "code": result.code,
            })
        })
        .collect()
}

/// Registra un evento por juego consultado, con el origen del FPS.
///
/// El nombre lo envía el cliente y puede contener datos personales. Solo se
/// persiste el nombre canónico del catálogo de juegos; lo que no exista en el
/// dataset se omite en vez de guardarse tal cual.
pub(crate) async fn record_simulation(db: &PgPool, report: &SimulationReport) {
    let keys: Vec<String> = report
        .results
        .iter()
        .map(|estimate| estimate.game.trim().to_lowercase())
        .collect();
    let canonical = catalog_games(db, &keys).await;

    for estimate in &report.results {
        let key = estimate.game.trim().to_lowercase();
        let Some(game) = canonical.get(&key) else {
            tracing::debug!("se omite un juego que no está en el catálogo de juegos");
            continue;
        };
        record(
            db,
            FPS_ESTIMATE,
            json!({
                "game": game,
                "origin": estimate.origin,
            }),
        )
        .await;
    }
}

/// Resuelve los nombres canónicos de `games` para las claves en minúsculas.
async fn catalog_games(db: &PgPool, keys: &[String]) -> HashMap<String, String> {
    if keys.is_empty() {
        return HashMap::new();
    }

    let lookup = sqlx::query(
        "SELECT lower(name) AS key, name \
         FROM games \
         WHERE lower(name) = ANY($1)",
    )
    .bind(keys)
    .fetch_all(db)
    .await;

    match lookup {
        Ok(rows) => rows
            .into_iter()
            .filter_map(|row| {
                let key: String = row.try_get("key").ok()?;
                let name: String = row.try_get("name").ok()?;
                Some((key, name))
            })
            .collect(),
        Err(failure) => {
            tracing::warn!(
                error = %failure,
                "no se pudo resolver el catálogo de juegos para el evento de uso"
            );
            HashMap::new()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::error_payloads;
    use crate::compatibility::{CompatibilityReport, CompatibilityResult, OverallStatus, Severity};

    fn result(rule: u8, code: &str, severity: Severity) -> CompatibilityResult {
        CompatibilityResult {
            rule,
            code: code.to_owned(),
            severity,
            components: Vec::new(),
            message: String::new(),
            missing_data: Vec::new(),
        }
    }

    #[test]
    fn solo_los_errores_de_compatibilidad_se_registran() {
        let report = CompatibilityReport {
            status: OverallStatus::CompatibleConAdvertencias,
            results: vec![
                result(5, "gpu_length", Severity::Error),
                result(8, "psu_power", Severity::Advertencia),
                result(9, "psu_connectors", Severity::Informacion),
                result(2, "memory_type", Severity::NoVerificable),
            ],
            measurements: Default::default(),
            consumption: Default::default(),
        };

        let payloads = error_payloads(&report);
        assert_eq!(payloads.len(), 1);
        assert_eq!(payloads[0]["rule"], 5);
        assert_eq!(payloads[0]["code"], "gpu_length");
    }
}
