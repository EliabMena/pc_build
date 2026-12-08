//! Tipos públicos de las configuraciones (spec 2.3).
//!
//! Una configuración guardada no tiene cuenta: su `public_id` es el enlace
//! público de solo lectura. El resumen suma precios y consumo conocidos y,
//! cuando falta un dato, lo informa en lugar de inventar un valor.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::{
    catalog::{Category, ComponentSummary},
    error::ErrorBody,
};

/// Cantidad máxima aceptada por línea; el esquema la guarda como `SMALLINT`.
pub(crate) const MAX_QUANTITY: i64 = i16::MAX as i64;

/// Cuerpo para guardar una configuración.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
pub struct CreateConfiguration {
    /// Piezas elegidas; puede ser parcial o vacía mientras se arma la PC.
    #[serde(default)]
    pub components: Vec<ComponentLineInput>,
}

/// Una pieza elegida dentro de una configuración.
#[derive(Debug, Clone, Deserialize, ToSchema)]
pub struct ComponentLineInput {
    /// Categoría de la pieza: `cpu`, `motherboard`, `memory`, `gpu`, `case`, `psu`, `cooler` o `storage`.
    pub category: Option<String>,
    /// Identificador de la pieza en el catálogo.
    pub component_id: Option<i64>,
    /// Unidades de la pieza. Para memoria son kits y para almacenamiento,
    /// unidades. En el resto de categorías debe ser 1.
    pub quantity: Option<i64>,
}

/// Línea ya validada, lista para consultar el catálogo.
#[derive(Debug, Clone, Copy)]
pub(crate) struct NewLine {
    pub(crate) category: Category,
    pub(crate) component_id: i64,
    pub(crate) quantity: i16,
}

/// Configuración validada antes de tocar la base.
#[derive(Debug, Clone, Default)]
pub(crate) struct CreateRequest {
    pub(crate) lines: Vec<NewLine>,
}

impl CreateConfiguration {
    /// Valida el cuerpo y devuelve las líneas listas para guardar.
    ///
    /// La existencia de cada pieza y su categoría real se comprueban al
    /// consultar PostgreSQL, dentro de la misma transacción que guarda.
    pub(crate) fn validate(&self) -> Result<CreateRequest, ErrorBody> {
        let mut lines = Vec::with_capacity(self.components.len());
        let mut categories = HashSet::new();
        let mut components = HashSet::new();

        for line in &self.components {
            let category = match clean(line.category.as_deref()) {
                Some(code) => Category::from_code(code).ok_or_else(|| {
                    ErrorBody::new("invalid_category", "La categoría indicada no es válida.")
                })?,
                None => {
                    return Err(ErrorBody::new(
                        "missing_category",
                        "Indica la categoría de cada pieza.",
                    ));
                }
            };

            let component_id = match line.component_id {
                Some(id) if id > 0 => id,
                Some(_) => {
                    return Err(ErrorBody::new(
                        "invalid_component_id",
                        "El identificador de la pieza debe ser mayor que cero.",
                    ));
                }
                None => {
                    return Err(ErrorBody::new(
                        "missing_component_id",
                        "Indica el identificador de cada pieza.",
                    ));
                }
            };

            let quantity = line.quantity.unwrap_or(1);
            if quantity < 1 {
                return Err(ErrorBody::new(
                    "invalid_quantity",
                    "La cantidad debe ser un número entero mayor que cero.",
                ));
            }
            if quantity > MAX_QUANTITY {
                return Err(ErrorBody::new(
                    "invalid_quantity",
                    "La cantidad no puede superar 32767.",
                ));
            }
            if !matches!(category, Category::Memory | Category::Storage) && quantity != 1 {
                return Err(ErrorBody::new(
                    "invalid_quantity",
                    "Solo la memoria y el almacenamiento admiten más de una unidad.",
                ));
            }

            if !matches!(category, Category::Storage) && !categories.insert(category) {
                return Err(ErrorBody::new(
                    "duplicate_category",
                    "Solo puede haber una pieza por categoría, salvo almacenamiento.",
                ));
            }
            if !components.insert((category, component_id)) {
                return Err(ErrorBody::new(
                    "duplicate_component",
                    "La misma pieza no puede repetirse: usa la cantidad.",
                ));
            }

            lines.push(NewLine {
                category,
                component_id,
                quantity: i16::try_from(quantity).map_err(|_| {
                    ErrorBody::new(
                        "invalid_quantity",
                        "La cantidad indicada es demasiado grande.",
                    )
                })?,
            });
        }

        Ok(CreateRequest { lines })
    }
}

fn clean(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|value| !value.is_empty())
}

/// Comprueba que el texto sea un UUID canónico y lo normaliza a minúsculas.
pub(crate) fn normalize_public_id(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    let bytes = normalized.as_bytes();
    if bytes.len() != 36 {
        return None;
    }
    for (index, byte) in bytes.iter().enumerate() {
        if matches!(index, 8 | 13 | 18 | 23) {
            if *byte != b'-' {
                return None;
            }
        } else if !byte.is_ascii_hexdigit() {
            return None;
        }
    }
    Some(normalized)
}

/// Configuración guardada y su resumen.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Configuration {
    /// Enlace público de solo lectura de la configuración.
    pub public_id: String,
    /// Piezas elegidas, una por categoría y varias de almacenamiento.
    pub components: Vec<ConfigurationComponent>,
    /// Precio total y consumo estimado con sus avisos de datos faltantes.
    pub summary: ConfigurationSummary,
}

/// Vista previa de una configuración, sin identificador ni persistencia.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ConfigurationPreview {
    /// Piezas elegidas, una por categoría y varias de almacenamiento.
    pub components: Vec<ConfigurationComponent>,
    /// Precio y consumo estimados con los datos del catálogo.
    pub summary: ConfigurationSummary,
}

/// Una pieza dentro de la configuración guardada.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ConfigurationComponent {
    /// Categoría de la pieza.
    pub category: Category,
    /// Datos públicos de la pieza tomados del catálogo.
    pub component: ComponentSummary,
    /// Unidades de la pieza; para memoria, kits.
    pub quantity: i16,
    /// Módulos totales de RAM (unidades por módulos del kit); `null` en el
    /// resto de categorías o si la fuente no declara los módulos del kit.
    pub modules: Option<i32>,
}

/// Resumen de la configuración.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ConfigurationSummary {
    /// Suma parcial de los precios conocidos; `null` si hay piezas pero
    /// ninguna tiene precio. Las piezas sin precio no suman cero.
    pub total_price: Option<f64>,
    /// `true` si todas las piezas tienen precio de referencia. Con `false`,
    /// `total_price` es parcial y `missing_prices` identifica lo que falta.
    pub price_complete: bool,
    /// Piezas sin precio de referencia.
    pub missing_prices: Vec<MissingComponent>,
    /// Consumo estimado de CPU y GPU con los datos del catálogo; `null` si no
    /// hay ninguna pieza de esas categorías con consumo declarado. El spec 2.5
    /// completará el cálculo con el resto de piezas y el margen.
    pub estimated_consumption_w: Option<i32>,
    /// `true` si todas las CPU y GPU presentes declaran su consumo. No implica
    /// que el total cubra el resto de piezas.
    pub consumption_complete: bool,
    /// `true` si la estimación no cubre todas las piezas ni el margen del spec
    /// 2.5. En 2.3 siempre es `true` porque solo se suman CPU y GPU.
    pub consumption_partial: bool,
    /// Piezas de CPU o GPU cuyo consumo no está declarado.
    pub missing_consumption: Vec<MissingComponent>,
}

/// Referencia a una pieza con un dato faltante.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MissingComponent {
    /// Categoría de la pieza.
    pub category: Category,
    /// Identificador de la pieza.
    pub component_id: i64,
    /// Nombre comercial de la pieza.
    pub name: String,
}

impl ConfigurationSummary {
    /// Construye el resumen a partir de las líneas y el consumo de cada una.
    pub(crate) fn build(
        components: &[ConfigurationComponent],
        consumption: &[Option<i32>],
    ) -> Self {
        let mut total_price = 0.0;
        let mut any_price = false;
        let mut price_complete = true;
        let mut missing_prices = Vec::new();

        let mut consumption_total = 0;
        let mut any_consumption = false;
        let mut consumption_complete = true;
        let mut missing_consumption = Vec::new();

        for (line, power) in components.iter().zip(consumption) {
            match line.component.reference_price {
                Some(price) => {
                    total_price += price * f64::from(line.quantity);
                    any_price = true;
                }
                None => {
                    price_complete = false;
                    missing_prices.push(MissingComponent::from(line));
                }
            }

            if matches!(line.category, Category::Cpu | Category::Gpu) {
                match power {
                    Some(watts) => {
                        consumption_total += watts;
                        any_consumption = true;
                    }
                    None => {
                        consumption_complete = false;
                        missing_consumption.push(MissingComponent::from(line));
                    }
                }
            }
        }

        let total_price = if any_price {
            Some((total_price * 100.0).round() / 100.0)
        } else if components.is_empty() {
            Some(0.0)
        } else {
            None
        };

        Self {
            total_price,
            price_complete,
            missing_prices,
            estimated_consumption_w: any_consumption.then_some(consumption_total),
            consumption_complete,
            consumption_partial: true,
            missing_consumption,
        }
    }
}

impl From<&ConfigurationComponent> for MissingComponent {
    fn from(line: &ConfigurationComponent) -> Self {
        Self {
            category: line.category,
            component_id: line.component.id,
            name: line.component.name.clone(),
        }
    }
}

/// Orden estable de las categorías en la respuesta.
pub(crate) fn category_order(category: Category) -> usize {
    match category {
        Category::Motherboard => 0,
        Category::Cpu => 1,
        Category::Gpu => 2,
        Category::Memory => 3,
        Category::Cooler => 4,
        Category::Psu => 5,
        Category::Case => 6,
        Category::Storage => 7,
    }
}
