//! Tipos públicos del dashboard y del reporte por configuración (spec 2.9).
//!
//! El dashboard solo publica agregados anónimos de los eventos de uso: piezas
//! más elegidas, errores de compatibilidad, rangos de presupuesto, juegos más
//! consultados y cobertura de los FPS por origen. El reporte por configuración
//! reúne piezas, compatibilidad, consumo, FPS estimados y costo en un documento
//! exportable, con las fuentes citadas como «dataset» y la nota de estimación
//! siempre presente.

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    catalog::Category, compatibility::CompatibilityReport, configurations::Configuration,
    fps::SimulationReport,
};

/// Máximo de elementos que devuelve cada lista del dashboard.
pub const DASHBOARD_TOP: i64 = 10;

/// Nota de estimación que acompaña siempre al reporte.
pub const FPS_ESTIMATION_NOTE: &str = "Los FPS del reporte son estimados: se publican como rango y confianza, no como una medición exacta.";

/// Nota de fuentes que acompaña siempre al reporte.
pub const SOURCE_NOTE: &str = "Las fuentes se citan como «dataset».";

/// Banda de presupuesto del dashboard, sobre precios de referencia en USD.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BudgetBand {
    /// Etiqueta en español de la banda.
    pub label: &'static str,
    /// Límite inferior incluido; `0` en la primera banda.
    pub min_price: f64,
    /// Límite superior excluido; `None` en la última banda.
    pub max_price: Option<f64>,
}

/// Bandas de presupuesto del dashboard, de menor a mayor.
pub const BUDGET_BANDS: [BudgetBand; 6] = [
    BudgetBand {
        label: "Menos de 500 USD",
        min_price: 0.0,
        max_price: Some(500.0),
    },
    BudgetBand {
        label: "500 a 999 USD",
        min_price: 500.0,
        max_price: Some(1000.0),
    },
    BudgetBand {
        label: "1000 a 1499 USD",
        min_price: 1000.0,
        max_price: Some(1500.0),
    },
    BudgetBand {
        label: "1500 a 1999 USD",
        min_price: 1500.0,
        max_price: Some(2000.0),
    },
    BudgetBand {
        label: "2000 a 2999 USD",
        min_price: 2000.0,
        max_price: Some(3000.0),
    },
    BudgetBand {
        label: "3000 USD o más",
        min_price: 3000.0,
        max_price: None,
    },
];

/// Dashboard agregado y anónimo de uso.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct DashboardReport {
    /// Piezas más elegidas al guardar configuraciones, de más a menos.
    pub most_selected_components: Vec<SelectedComponent>,
    /// Reglas de compatibilidad con error, de más a menos frecuentes.
    pub compatibility_errors: Vec<CompatibilityErrorCount>,
    /// Distribución de presupuestos observados; incluye las bandas sin datos.
    pub budget_ranges: Vec<BudgetRangeCount>,
    /// Juegos más consultados en el simulador de FPS.
    pub most_queried_games: Vec<GameQueryCount>,
    /// Cobertura de los FPS consultados según su origen.
    pub data_coverage: DataCoverage,
    /// Notas permanentes en español sobre el alcance del panel.
    pub notes: Vec<String>,
}

/// Pieza elegida con la cantidad de configuraciones que la incluyeron.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct SelectedComponent {
    /// Categoría de la pieza.
    pub category: Category,
    /// Identificador de la pieza en el catálogo.
    pub component_id: i64,
    /// Nombre actual en el catálogo; `null` si la pieza ya no está.
    pub name: Option<String>,
    /// Veces que la pieza se eligió al guardar una configuración.
    pub selections: i64,
}

/// Regla de compatibilidad con error y su frecuencia.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct CompatibilityErrorCount {
    /// Número de la regla del spec 2.4 (1 a 11).
    pub rule: u8,
    /// Código estable de la comprobación.
    pub code: String,
    /// Veces que la regla falló con gravedad de error.
    pub occurrences: i64,
}

/// Configuraciones observadas dentro de una banda de presupuesto.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct BudgetRangeCount {
    /// Etiqueta en español de la banda.
    pub label: String,
    /// Límite inferior incluido, en USD.
    pub min_price: f64,
    /// Límite superior excluido, en USD; `null` en la última banda.
    pub max_price: Option<f64>,
    /// Configuraciones guardadas cuyo total cae en la banda.
    pub configurations: i64,
}

/// Juego consultado y su frecuencia en el simulador.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct GameQueryCount {
    /// Nombre canónico del juego en el catálogo.
    pub game: String,
    /// Veces que se pidió una estimación para ese juego.
    pub queries: i64,
}

/// Cobertura de los FPS consultados según el origen del dato.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct DataCoverage {
    /// Estimaciones con dato directo del dataset.
    pub direct: i64,
    /// Estimaciones del modelo a partir de puntajes.
    pub estimated: i64,
    /// Estimaciones extrapoladas desde una GPU similar.
    pub extrapolated: i64,
    /// Consultas sin datos suficientes.
    pub insufficient: i64,
    /// Total de juegos consultados.
    pub total: i64,
}

impl DataCoverage {
    /// Suma las categorías para fijar el total.
    pub fn with_total(mut self) -> Self {
        self.total = self.direct + self.estimated + self.extrapolated + self.insufficient;
        self
    }
}

/// Cuerpo del reporte por configuración.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
pub struct ReportRequest {
    /// Enlace público de la configuración guardada que se reporta.
    pub public_id: Option<String>,
    /// Juegos a incluir en los FPS estimados.
    #[serde(default)]
    pub games: Vec<String>,
    /// Resolución: `1080p`, `1440p` o `4K`.
    pub resolution: Option<String>,
    /// Calidad gráfica: `low`, `medium`, `high` o `ultra`.
    pub quality: Option<String>,
}

/// Reporte exportable de una configuración guardada.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ConfigurationReport {
    /// Piezas, costo y resumen de consumo de la configuración.
    pub configuration: Configuration,
    /// Compatibilidad completa y consumo estimado, según el spec 2.4.
    pub compatibility: CompatibilityReport,
    /// FPS estimados por juego, según el spec 2.7.
    pub fps: SimulationReport,
    /// Fuentes citadas; siempre «dataset».
    pub sources: Vec<String>,
    /// Notas permanentes, incluida la de FPS estimados.
    pub notes: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::{BUDGET_BANDS, DataCoverage, FPS_ESTIMATION_NOTE, SOURCE_NOTE};

    #[test]
    fn las_bandas_cubren_todos_los_precios_sin_huecos() {
        let first = BUDGET_BANDS.first();
        assert!(first.is_some_and(|band| band.min_price == 0.0));

        for pair in BUDGET_BANDS.windows(2) {
            assert_eq!(
                pair[0].max_price,
                Some(pair[1].min_price),
                "las bandas deben encadenarse sin huecos"
            );
        }

        assert!(
            BUDGET_BANDS
                .last()
                .is_some_and(|band| band.max_price.is_none()),
            "la última banda no tiene límite superior"
        );
    }

    #[test]
    fn las_bandas_tienen_etiquetas_unicas() {
        let mut labels: Vec<&str> = BUDGET_BANDS.iter().map(|band| band.label).collect();
        labels.sort_unstable();
        labels.dedup();
        assert_eq!(labels.len(), BUDGET_BANDS.len());
    }

    #[test]
    fn la_cobertura_suma_sus_categorias() {
        let coverage = DataCoverage {
            direct: 2,
            estimated: 3,
            extrapolated: 1,
            insufficient: 4,
            total: 0,
        }
        .with_total();

        assert_eq!(coverage.total, 10);
    }

    #[test]
    fn las_notas_del_reporte_mencionan_estimacion_y_dataset() {
        assert!(FPS_ESTIMATION_NOTE.contains("estimados"));
        assert!(SOURCE_NOTE.contains("dataset"));
    }
}
