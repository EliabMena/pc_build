//! Tipos públicos del validador de compatibilidad (spec 2.4).
//!
//! Cada regla devuelve un resultado con su gravedad y las piezas
//! involucradas. Un dato ausente produce `no_verificable` e indica qué falta;
//! nunca se interpreta como compatible.

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::catalog::Category;
use crate::configurations::ComponentLineInput;

/// Cuerpo para validar una configuración sin guardarla.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
pub struct CompatibilityRequest {
    /// Piezas elegidas; puede ser una configuración parcial o vacía.
    #[serde(default)]
    pub components: Vec<ComponentLineInput>,
}

/// Gravedad de un resultado del validador.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    /// La configuración no funciona o puede dañarse.
    Error,
    /// Funciona, pero con poca holgura o una recomendación pendiente.
    Advertencia,
    /// La regla se cumple, o el resultado es útil sin ser un problema.
    Informacion,
    /// Falta un dato y no se puede afirmar nada.
    NoVerificable,
}

/// Estado global de la configuración.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum OverallStatus {
    /// Todas las reglas aplicables se cumplen.
    Compatible,
    /// Se cumple, pero hay advertencias.
    CompatibleConAdvertencias,
    /// Al menos una regla incumplida con gravedad de error.
    Incompatible,
    /// Faltan piezas obligatorias o datos para verificar alguna regla.
    Incompleta,
}

/// Pieza involucrada en un resultado.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct ComponentRef {
    /// Categoría de la pieza.
    pub category: Category,
    /// Identificador de la pieza en el catálogo.
    pub component_id: i64,
    /// Nombre comercial de la pieza.
    pub name: String,
}

/// Resultado de una regla del validador.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct CompatibilityResult {
    /// Número de la regla del spec 2.4 (1 a 11).
    pub rule: u8,
    /// Código estable de la comprobación, para clientes y pruebas.
    pub code: String,
    /// Gravedad del resultado.
    pub severity: Severity,
    /// Piezas involucradas en la comprobación.
    pub components: Vec<ComponentRef>,
    /// Explicación en lenguaje simple, en español.
    pub message: String,
    /// Datos que faltan para verificar la regla; vacío si no falta ninguno.
    pub missing_data: Vec<String>,
}

/// Medidas que el visor 3D necesita para mostrar la configuración.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct CompatibilityMeasurements {
    /// Holgura entre la GPU y el máximo del gabinete, en mm. Negativa si la
    /// GPU no cabe; `null` si falta alguna de las dos medidas.
    pub gpu_clearance_mm: Option<i32>,
    /// Margen entre la potencia de la fuente y el consumo estimado, en W.
    /// Negativo si la fuente no alcanza; `null` si falta algún dato.
    pub psu_margin_w: Option<i32>,
}

/// Informe completo del validador.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct CompatibilityReport {
    /// Estado global de la configuración.
    pub status: OverallStatus,
    /// Resultados de las reglas aplicables, en orden de regla.
    pub results: Vec<CompatibilityResult>,
    /// Medidas relevantes para el visor 3D.
    pub measurements: CompatibilityMeasurements,
}
