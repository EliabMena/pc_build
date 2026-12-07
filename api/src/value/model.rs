//! Tipos públicos del costo-beneficio (spec 2.8).
//!
//! Calcula precio por FPS estimado y por punto de rendimiento, compara hasta
//! tres configuraciones lado a lado y propone alternativas de la misma
//! categoría que mejoran la relación precio/rendimiento sin romper la
//! compatibilidad. Una pieza sin precio se informa y se excluye del cálculo:
//! nunca se asume cero.

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    catalog::Category,
    compatibility::OverallStatus,
    configurations::ComponentLineInput,
    error::ErrorBody,
    fps::{Confidence, FpsRange, SimulationParams, SimulationRequest, SimulationStatus},
};

/// Máximo de configuraciones que se comparan lado a lado.
pub const MAX_CONFIGURATIONS: usize = 3;

/// Máximo de alternativas sugeridas por categoría y configuración.
pub const MAX_SUGGESTIONS_PER_CATEGORY: usize = 3;

/// Alternativas que se validan por categoría; acota el costo de reutilizar el
/// validador de compatibilidad (spec 2.4) para cada candidata.
pub(crate) const MAX_CANDIDATES_PER_CATEGORY: usize = 10;

/// Cuerpo de la comparación de costo-beneficio.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
pub struct ValueRequest {
    /// Configuraciones a comparar, entre 1 y 3.
    #[serde(default)]
    pub configurations: Vec<ValueConfigurationInput>,
    /// Juegos para estimar los FPS con el simulador del spec 2.7.
    #[serde(default)]
    pub games: Vec<String>,
    /// Resolución: `1080p`, `1440p` o `4K`.
    pub resolution: Option<String>,
    /// Calidad gráfica: `low`, `medium`, `high` o `ultra`.
    pub quality: Option<String>,
}

/// Una configuración dentro de la comparación.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
pub struct ValueConfigurationInput {
    /// Etiqueta opcional para identificar la configuración en la comparación.
    pub label: Option<String>,
    /// Piezas elegidas; puede ser parcial.
    #[serde(default)]
    pub components: Vec<ComponentLineInput>,
}

/// Configuración ya validada, con su simulación de FPS.
#[derive(Debug, Clone)]
pub(crate) struct ValueConfigurationParams {
    pub(crate) label: Option<String>,
    pub(crate) simulation: SimulationParams,
}

/// Petición validada antes de consultar la base.
#[derive(Debug, Clone)]
pub(crate) struct ValueParams {
    pub(crate) configurations: Vec<ValueConfigurationParams>,
}

impl ValueRequest {
    /// Valida el cuerpo y deja cada configuración lista para el simulador.
    pub(crate) fn validate(&self) -> Result<ValueParams, ErrorBody> {
        if self.configurations.is_empty() || self.configurations.len() > MAX_CONFIGURATIONS {
            return Err(ErrorBody::new(
                "invalid_configuration_count",
                "Indica entre 1 y 3 configuraciones para comparar.",
            ));
        }

        let mut configurations = Vec::with_capacity(self.configurations.len());
        for configuration in &self.configurations {
            let simulation = SimulationRequest {
                components: configuration.components.clone(),
                games: self.games.clone(),
                resolution: self.resolution.clone(),
                quality: self.quality.clone(),
            }
            .validate()?;
            configurations.push(ValueConfigurationParams {
                label: clean_label(configuration.label.as_deref()),
                simulation,
            });
        }

        Ok(ValueParams { configurations })
    }
}

fn clean_label(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

/// Estado del cálculo de precio de una configuración.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PriceStatus {
    /// Todas las piezas tienen precio de referencia.
    Completo,
    /// Se calculó con las piezas que tienen precio y se excluyeron las demás.
    Parcial,
    /// Ninguna pieza tiene precio: no hay total que calcular.
    SinPrecios,
}

/// Pieza excluida del cálculo por no traer precio de referencia.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MissingPrice {
    /// Categoría de la pieza.
    pub category: Category,
    /// Identificador de la pieza en el catálogo.
    pub component_id: i64,
    /// Nombre comercial de la pieza.
    pub name: String,
    /// Motivo, en español, por el que no entra al cálculo.
    pub reason: String,
}

/// Aporte de una pieza al rendimiento de la configuración.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct PerformancePart {
    /// Categoría de la pieza con puntaje de rendimiento.
    pub category: Category,
    /// Identificador de la pieza en el catálogo.
    pub component_id: i64,
    /// Nombre comercial de la pieza.
    pub name: String,
    /// Puntaje de rendimiento del modelo de FPS (spec 2.6).
    pub points: f64,
    /// Precio de referencia; `null` si la fuente no lo trae.
    pub reference_price: Option<f64>,
    /// Precio por punto de rendimiento; `null` sin precio.
    pub price_per_point: Option<f64>,
}

/// Pieza sin puntaje de rendimiento en el modelo de FPS.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MissingPerformance {
    /// Categoría de la pieza.
    pub category: Category,
    /// Identificador de la pieza en el catálogo.
    pub component_id: i64,
    /// Nombre comercial de la pieza.
    pub name: String,
    /// Motivo, en español, por el que no suma puntos de rendimiento.
    pub reason: String,
}

/// Precio por FPS estimado de un juego.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct GameValue {
    /// Juego consultado.
    pub game: String,
    /// `ok` si hay FPS; `insufficient` si no hay datos.
    pub status: SimulationStatus,
    /// FPS con rango; `null` si no hay datos suficientes.
    pub fps: Option<FpsRange>,
    /// Confianza de la estimación; `null` sin FPS.
    pub confidence: Option<Confidence>,
    /// Etiqueta obligatoria `Estimado`; `null` sin FPS.
    pub label: Option<String>,
    /// Precio por FPS central: precio de CPU y GPU entre el FPS; `null` sin FPS
    /// o si falta el precio de alguna de esas piezas.
    pub price_per_fps: Option<f64>,
    /// Explicación en español del origen y de los datos faltantes.
    pub message: String,
}

/// Pieza con precio y puntos de rendimiento, usada en las sugerencias.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ComponentValue {
    /// Categoría de la pieza.
    pub category: Category,
    /// Identificador de la pieza en el catálogo.
    pub component_id: i64,
    /// Nombre comercial de la pieza.
    pub name: String,
    /// Precio de referencia.
    pub reference_price: f64,
    /// Puntaje de rendimiento del modelo de FPS.
    pub points: f64,
    /// Precio por punto de rendimiento.
    pub price_per_point: f64,
}

/// Alternativa sugerida de la misma categoría.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Suggestion {
    /// Categoría de la pieza reemplazada.
    pub category: Category,
    /// Pieza que se propone reemplazar.
    pub current: ComponentValue,
    /// Alternativa con mejor relación precio/rendimiento.
    pub alternative: ComponentValue,
    /// Mejora porcentual de la relación precio/rendimiento.
    pub improvement_percent: f64,
    /// Estado del validador al sustituir la pieza: solo `compatible` o
    /// `compatible_con_advertencias`; nunca `incompatible` ni `incompleta`.
    pub compatibility: OverallStatus,
    /// Explicación en español de la sugerencia.
    pub message: String,
}

/// Resultado de una configuración.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ValueReport {
    /// Etiqueta indicada por el cliente; `null` si no se envió.
    pub label: Option<String>,
    /// Estado del validador de compatibilidad para la configuración.
    pub compatibility: OverallStatus,
    /// Precio total de las piezas con precio; `null` si ninguna tiene.
    pub total_price: Option<f64>,
    /// Estado del cálculo de precio.
    pub price_status: PriceStatus,
    /// Piezas excluidas del cálculo por no traer precio.
    pub missing_prices: Vec<MissingPrice>,
    /// Suma de puntos de rendimiento de CPU y GPU; `null` si no hay ninguno.
    pub performance_points: Option<f64>,
    /// Piezas que aportan puntos de rendimiento.
    pub performance: Vec<PerformancePart>,
    /// Piezas obligatorias para el rendimiento sin puntaje en el modelo.
    pub missing_performance: Vec<MissingPerformance>,
    /// Precio por punto de rendimiento: precio de las piezas que aportan puntos
    /// entre esos puntos; `null` sin puntos o si alguna de ellas no trae precio.
    pub price_per_point: Option<f64>,
    /// Precio por FPS estimado, en el orden de los juegos solicitados.
    pub games: Vec<GameValue>,
    /// Alternativas compatibles con mejor relación precio/rendimiento.
    pub suggestions: Vec<Suggestion>,
}

/// Informe de la comparación de costo-beneficio.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ValueComparisonReport {
    /// Resolución canónica usada, por ejemplo `1920x1080`.
    pub resolution: String,
    /// Calidad usada.
    pub quality: String,
    /// Resultado por configuración, en el orden solicitado.
    pub configurations: Vec<ValueReport>,
    /// Notas permanentes en español sobre el cálculo.
    pub notes: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::{MAX_CONFIGURATIONS, ValueRequest};
    use crate::configurations::ComponentLineInput;
    use serde_json::json;

    fn linea(category: &str, id: i64) -> ComponentLineInput {
        ComponentLineInput {
            category: Some(category.to_owned()),
            component_id: Some(id),
            quantity: None,
        }
    }

    fn peticion(configuraciones: usize) -> ValueRequest {
        ValueRequest {
            configurations: (0..configuraciones)
                .map(|_| super::ValueConfigurationInput {
                    label: Some("  Base  ".to_owned()),
                    components: vec![linea("gpu", 19941)],
                })
                .collect(),
            games: vec!["Apex Legends".to_owned()],
            resolution: Some("1080p".to_owned()),
            quality: Some("medium".to_owned()),
        }
    }

    #[test]
    fn acepta_hasta_tres_configuraciones() {
        assert!(peticion(1).validate().is_ok());
        assert!(peticion(MAX_CONFIGURATIONS).validate().is_ok());
    }

    #[test]
    fn rechaza_cero_o_mas_de_tres_configuraciones() {
        for cantidad in [0, MAX_CONFIGURATIONS + 1] {
            let error = peticion(cantidad).validate().err();
            assert_eq!(
                error.map(|body| body.code),
                Some("invalid_configuration_count".to_owned()),
                "cantidad {cantidad}"
            );
        }
    }

    #[test]
    fn la_etiqueta_vacia_queda_nula_y_la_otra_se_recorta() -> Result<(), Box<dyn std::error::Error>>
    {
        let mut request = peticion(2);
        request.configurations[0].label = Some("   ".to_owned());
        request.configurations[1].label = Some("  Gama media  ".to_owned());

        let params = request.validate().map_err(|body| body.code)?;
        assert_eq!(params.configurations[0].label, None);
        assert_eq!(
            params.configurations[1].label.as_deref(),
            Some("Gama media")
        );
        Ok(())
    }

    #[test]
    fn una_configuracion_invalida_no_pasa() {
        let mut request = peticion(1);
        request.configurations[0].components = vec![linea("gpu", 0)];

        assert_eq!(
            request.validate().err().map(|body| body.code),
            Some("invalid_component_id".to_owned())
        );
    }

    #[test]
    fn el_cuerpo_vacio_se_rechaza_por_la_cantidad() {
        let body: ValueRequest = serde_json::from_value(json!({})).unwrap_or_default();
        assert_eq!(
            body.validate().err().map(|body| body.code),
            Some("invalid_configuration_count".to_owned())
        );
    }

    #[test]
    fn exige_juegos_resolucion_y_calidad() {
        let mut request = peticion(1);
        request.games.clear();
        assert_eq!(
            request.validate().err().map(|body| body.code),
            Some("missing_games".to_owned())
        );

        let mut request = peticion(1);
        request.resolution = None;
        assert_eq!(
            request.validate().err().map(|body| body.code),
            Some("missing_resolution".to_owned())
        );

        let mut request = peticion(1);
        request.quality = Some("épica".to_owned());
        assert_eq!(
            request.validate().err().map(|body| body.code),
            Some("invalid_quality".to_owned())
        );
    }
}
