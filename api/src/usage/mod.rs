//! Registro de eventos de uso anónimos para el dashboard (spec 2.9).
//!
//! Solo se guardan el tipo de evento y una carga agregable: categoría y pieza,
//! regla incumplida, total de presupuesto o juego y origen del FPS. Nunca se
//! registran datos personales, direcciones IP, agentes de usuario ni el enlace
//! de la configuración. Un fallo al registrar es auxiliar para las
//! estadísticas: se anota en los logs y no interrumpe la respuesta principal.

use serde_json::{Value, json};
use sqlx::PgPool;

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
    for result in report
        .results
        .iter()
        .filter(|result| result.severity == Severity::Error)
    {
        record(
            db,
            COMPATIBILITY_ERROR,
            json!({
                "rule": result.rule,
                "code": result.code,
            }),
        )
        .await;
    }
}

/// Registra un evento por juego consultado, con el origen del FPS.
pub(crate) async fn record_simulation(db: &PgPool, report: &SimulationReport) {
    for estimate in &report.results {
        record(
            db,
            FPS_ESTIMATE,
            json!({
                "game": estimate.game,
                "origin": estimate.origin,
            }),
        )
        .await;
    }
}
