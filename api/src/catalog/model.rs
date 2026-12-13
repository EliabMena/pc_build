//! Tipos públicos del catálogo (spec 2.2).

use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::error::ErrorBody;

/// Tamaño de página máximo que acepta el listado.
pub const MAX_PAGE_SIZE: i64 = 100;

/// Categorías del catálogo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Cpu,
    Motherboard,
    Memory,
    Gpu,
    Case,
    Psu,
    Cooler,
    Storage,
}

impl Category {
    const ALL: [Self; 8] = [
        Self::Cpu,
        Self::Motherboard,
        Self::Memory,
        Self::Gpu,
        Self::Case,
        Self::Psu,
        Self::Cooler,
        Self::Storage,
    ];

    /// Código de la categoría tal como se guarda en PostgreSQL.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Cpu => "cpu",
            Self::Motherboard => "motherboard",
            Self::Memory => "memory",
            Self::Gpu => "gpu",
            Self::Case => "case",
            Self::Psu => "psu",
            Self::Cooler => "cooler",
            Self::Storage => "storage",
        }
    }

    /// Interpreta el código de una categoría.
    pub fn from_code(code: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|category| category.as_str() == code)
    }

    fn empty_specs(self) -> ComponentSpecs {
        match self {
            Self::Cpu => ComponentSpecs::Cpu(CpuSpecs::default()),
            Self::Motherboard => ComponentSpecs::Motherboard(MotherboardSpecs::default()),
            Self::Memory => ComponentSpecs::Memory(MemorySpecs::default()),
            Self::Gpu => ComponentSpecs::Gpu(GpuSpecs::default()),
            Self::Case => ComponentSpecs::Case(CaseSpecs::default()),
            Self::Psu => ComponentSpecs::Psu(PsuSpecs::default()),
            Self::Cooler => ComponentSpecs::Cooler(CoolerSpecs::default()),
            Self::Storage => ComponentSpecs::Storage(StorageSpecs::default()),
        }
    }
}

/// Parámetros del listado del catálogo.
#[derive(Debug, Clone, Default, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct CatalogQuery {
    /// Categoría obligatoria: `cpu`, `motherboard`, `memory`, `gpu`, `case`, `psu`, `cooler` o `storage`.
    #[param(required = true)]
    pub category: Option<String>,
    /// Texto libre para buscar en el nombre o la marca.
    pub q: Option<String>,
    /// Marca exacta, sin distinguir mayúsculas.
    pub brand: Option<String>,
    /// Socket del CPU o de la placa madre.
    pub socket: Option<String>,
    /// Tipo de memoria de la placa madre o del kit.
    pub memory_type: Option<String>,
    /// Precio de referencia mínimo.
    #[param(value_type = Option<f64>)]
    pub min_price: Option<String>,
    /// Precio de referencia máximo.
    #[param(value_type = Option<f64>)]
    pub max_price: Option<String>,
    /// Orden: `name` (predeterminado) o `price`.
    pub sort: Option<String>,
    /// Dirección: `asc` (predeterminada) o `desc`.
    pub order: Option<String>,
    /// Página, desde 1.
    #[param(value_type = Option<i64>)]
    pub page: Option<String>,
    /// Tamaño de página, entre 1 y 100.
    #[param(value_type = Option<i64>)]
    pub page_size: Option<String>,
    /// Filtro "solo compatibles" con una configuración; espera al spec 2.4.
    /// Mientras tanto se rechaza con 400 en lugar de ignorarse.
    pub compatible: Option<String>,
}

/// Criterio de orden del listado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Sort {
    Name,
    Price,
}

/// Dirección del orden.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Order {
    Asc,
    Desc,
}

/// Listado ya validado y listo para consultar.
#[derive(Debug, Clone)]
pub(crate) struct ListRequest {
    pub(crate) category: Category,
    pub(crate) search: Option<String>,
    pub(crate) brand: Option<String>,
    pub(crate) socket: Option<String>,
    pub(crate) memory_type: Option<String>,
    pub(crate) min_price: Option<f64>,
    pub(crate) max_price: Option<f64>,
    pub(crate) sort: Sort,
    pub(crate) order: Order,
    pub(crate) page: i64,
    pub(crate) page_size: i64,
    pub(crate) offset: i64,
}

impl CatalogQuery {
    /// Valida los parámetros y los convierte en una consulta tipada.
    ///
    /// Los mensajes están en español y no exponen detalle técnico.
    pub(crate) fn validate(&self) -> Result<ListRequest, ErrorBody> {
        let category = match clean(self.category.as_deref()) {
            Some(code) => Category::from_code(code).ok_or_else(|| {
                ErrorBody::new("invalid_category", "La categoría indicada no es válida.")
            })?,
            None => {
                return Err(ErrorBody::new(
                    "missing_category",
                    "Indica la categoría del catálogo.",
                ));
            }
        };

        if self.compatible.is_some() {
            return Err(ErrorBody::new(
                "filter_not_available",
                "El filtro de compatibilidad todavía no está disponible.",
            ));
        }

        let socket = clean(self.socket.as_deref()).map(str::to_owned);
        if socket.is_some() && !matches!(category, Category::Cpu | Category::Motherboard) {
            return Err(ErrorBody::new(
                "invalid_filter",
                "El filtro socket solo aplica a CPU y placa madre.",
            ));
        }

        let memory_type = clean(self.memory_type.as_deref()).map(str::to_owned);
        if memory_type.is_some() && !matches!(category, Category::Motherboard | Category::Memory) {
            return Err(ErrorBody::new(
                "invalid_filter",
                "El filtro memory_type solo aplica a placa madre y memoria.",
            ));
        }

        let min_price = parse_price(self.min_price.as_deref(), PriceBound::Minimum)?;
        let max_price = parse_price(self.max_price.as_deref(), PriceBound::Maximum)?;
        if let (Some(minimum), Some(maximum)) = (min_price, max_price)
            && minimum > maximum
        {
            return Err(ErrorBody::new(
                "invalid_price_range",
                "El precio mínimo no puede ser mayor que el máximo.",
            ));
        }

        let sort = match clean(self.sort.as_deref()).unwrap_or("name") {
            "name" => Sort::Name,
            "price" => Sort::Price,
            "performance" => {
                return Err(ErrorBody::new(
                    "sort_not_available",
                    "El orden por rendimiento todavía no está disponible.",
                ));
            }
            _ => {
                return Err(ErrorBody::new(
                    "invalid_sort",
                    "El orden debe ser name o price.",
                ));
            }
        };

        let order = match clean(self.order.as_deref()).unwrap_or("asc") {
            "asc" => Order::Asc,
            "desc" => Order::Desc,
            _ => {
                return Err(ErrorBody::new(
                    "invalid_order",
                    "La dirección debe ser asc o desc.",
                ));
            }
        };

        let page = match clean(self.page.as_deref()) {
            Some(raw) => raw.parse::<i64>().map_err(|_| {
                ErrorBody::new(
                    "invalid_page",
                    "La página debe ser un número entero mayor que cero.",
                )
            })?,
            None => 1,
        };
        if page < 1 {
            return Err(ErrorBody::new(
                "invalid_page",
                "La página debe ser un número entero mayor que cero.",
            ));
        }

        let page_size = match clean(self.page_size.as_deref()) {
            Some(raw) => raw.parse::<i64>().map_err(|_| {
                ErrorBody::new(
                    "invalid_page_size",
                    "El tamaño de página debe estar entre 1 y 100.",
                )
            })?,
            None => 20,
        };
        if !(1..=MAX_PAGE_SIZE).contains(&page_size) {
            return Err(ErrorBody::new(
                "invalid_page_size",
                "El tamaño de página debe estar entre 1 y 100.",
            ));
        }

        let offset = page
            .checked_sub(1)
            .and_then(|value| value.checked_mul(page_size))
            .ok_or_else(|| {
                ErrorBody::new("invalid_page", "La página indicada es demasiado grande.")
            })?;

        Ok(ListRequest {
            category,
            search: clean(self.q.as_deref()).map(str::to_owned),
            brand: clean(self.brand.as_deref()).map(str::to_owned),
            socket,
            memory_type,
            min_price,
            max_price,
            sort,
            order,
            page,
            page_size,
            offset,
        })
    }
}

enum PriceBound {
    Minimum,
    Maximum,
}

fn parse_price(value: Option<&str>, bound: PriceBound) -> Result<Option<f64>, ErrorBody> {
    let Some(raw) = clean(value) else {
        return Ok(None);
    };
    let price = raw.parse::<f64>().map_err(|_| match bound {
        PriceBound::Minimum => {
            ErrorBody::new("invalid_min_price", "El precio mínimo debe ser un número.")
        }
        PriceBound::Maximum => {
            ErrorBody::new("invalid_max_price", "El precio máximo debe ser un número.")
        }
    })?;
    if !price.is_finite() || price < 0.0 {
        return Err(ErrorBody::new(
            "invalid_price",
            "El precio no puede ser negativo.",
        ));
    }
    Ok(Some(price))
}

fn clean(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|value| !value.is_empty())
}

/// Especificación clave de una pieza para el listado.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct KeySpec {
    /// Campo de la especificación, con el mismo nombre que usa el detalle.
    pub field: String,
    /// Valor real de la pieza para ese campo.
    pub value: KeySpecValue,
}

/// Valor de una especificación clave, tal como lo entrega la fuente.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(untagged)]
pub enum KeySpecValue {
    /// Texto.
    Text(String),
    /// Número entero.
    Integer(i64),
    /// Lista de textos.
    Texts(Vec<String>),
    /// Lista de números enteros.
    Integers(Vec<i32>),
}

/// Pieza resumida para las páginas del listado.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ComponentSummary {
    /// Identificador de la pieza.
    pub id: i64,
    /// Categoría de la pieza.
    pub category: Category,
    /// Marca de la pieza.
    pub brand: String,
    /// Nombre comercial.
    pub name: String,
    /// Precio de referencia; `null` cuando la fuente no lo trae.
    pub reference_price: Option<f64>,
    /// Modelo 3D asignado; `null` hasta que se cierre el spec 1.7.
    pub model_key: Option<String>,
    /// Especificaciones clave de la categoría; solo campos con dato real.
    pub key_specs: Vec<KeySpec>,
    /// Cantidad de campos requeridos presentes y total.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completeness: Option<Completeness>,
}

/// Conteo de campos requeridos presentes sobre el total aplicable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct Completeness {
    pub present: usize,
    pub total: usize,
}

impl Completeness {
    pub(crate) fn from_missing(category: Category, missing: usize) -> Self {
        let specs_required = category.empty_specs().missing_fields().len();
        let connector_required = usize::from(matches!(category, Category::Gpu | Category::Psu));
        let total = specs_required + 2 + connector_required;
        Self {
            present: total.saturating_sub(missing),
            total,
        }
    }
}

/// Página del listado del catálogo.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ComponentPage {
    /// Piezas de esta página.
    pub items: Vec<ComponentSummary>,
    /// Total de piezas que cumplen los filtros.
    pub total: i64,
    /// Página entregada, desde 1.
    pub page: i64,
    /// Tamaño de página usado.
    pub page_size: i64,
}

/// Conector de energía de una GPU o de una fuente.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema, sqlx::FromRow)]
pub struct PowerConnector {
    /// Tipo de conector.
    pub connector_type: String,
    /// Cantidad de conectores de ese tipo.
    pub quantity: i16,
}

/// Especificaciones de un CPU.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct CpuSpecs {
    /// Socket del procesador.
    #[schema(required = true)]
    pub socket: Option<String>,
    /// Consumo típico en vatios.
    #[schema(required = true)]
    pub tdp_w: Option<i32>,
    /// Modelo de gráficos integrados; `null` es desconocido.
    #[schema(required = true)]
    pub integrated_graphics: Option<String>,
}

/// Especificaciones de una placa madre.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct MotherboardSpecs {
    /// Socket del procesador.
    #[schema(required = true)]
    pub socket: Option<String>,
    /// Tipo de memoria admitido.
    #[schema(required = true)]
    pub memory_type: Option<String>,
    /// Formato de la placa.
    #[schema(required = true)]
    pub form_factor: Option<String>,
    /// Ranuras de memoria.
    #[schema(required = true)]
    pub memory_slots: Option<i16>,
    /// Capacidad máxima de memoria en GB.
    #[schema(required = true)]
    pub max_memory_gb: Option<i32>,
    /// Ranuras M.2.
    #[schema(required = true)]
    pub m2_slots: Option<i16>,
    /// Puertos SATA.
    #[schema(required = true)]
    pub sata_ports: Option<i16>,
}

/// Especificaciones de un kit de memoria.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct MemorySpecs {
    /// Tipo de memoria.
    #[schema(required = true)]
    pub memory_type: Option<String>,
    /// Cantidad de módulos del kit.
    #[schema(required = true)]
    pub module_count: Option<i16>,
    /// Capacidad total del kit en GB.
    #[schema(required = true)]
    pub capacity_gb: Option<i32>,
    /// Velocidad en MHz.
    #[schema(required = true)]
    pub speed_mhz: Option<i32>,
    /// Iluminación RGB.
    #[schema(required = true)]
    pub lighting: Option<bool>,
}

/// Especificaciones de una GPU.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct GpuSpecs {
    /// Fabricante del chip, no de la ensambladora.
    #[schema(required = true)]
    pub chip_manufacturer: Option<String>,
    /// Longitud de la tarjeta en milímetros.
    #[schema(required = true)]
    pub length_mm: Option<i32>,
    /// Consumo en vatios.
    #[schema(required = true)]
    pub power_consumption_w: Option<i32>,
}

/// Especificaciones de un gabinete.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct CaseSpecs {
    /// Formatos de placa admitidos.
    #[schema(required = true)]
    pub supported_motherboard_form_factors: Option<Vec<String>>,
    /// Longitud máxima de GPU en milímetros.
    #[schema(required = true)]
    pub max_gpu_length_mm: Option<i32>,
    /// Altura máxima del cooler en milímetros.
    #[schema(required = true)]
    pub max_cooler_height_mm: Option<i32>,
    /// Tamaños de radiador admitidos en milímetros.
    #[schema(required = true)]
    pub supported_radiators_mm: Option<Vec<i32>>,
}

/// Especificaciones de una fuente.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct PsuSpecs {
    /// Potencia en vatios.
    #[schema(required = true)]
    pub wattage_w: Option<i32>,
    /// Certificación de eficiencia.
    #[schema(required = true)]
    pub efficiency_certification: Option<String>,
}

/// Especificaciones de un cooler.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct CoolerSpecs {
    /// Tipo de cooler: `air` o `liquid`.
    #[schema(required = true)]
    pub cooler_type: Option<String>,
    /// Altura del cooler de aire en milímetros.
    #[schema(required = true)]
    pub air_height_mm: Option<i32>,
    /// Tamaño del radiador en milímetros.
    #[schema(required = true)]
    pub radiator_size_mm: Option<i32>,
    /// Sockets admitidos.
    #[schema(required = true)]
    pub supported_sockets: Option<Vec<String>>,
}

/// Especificaciones de una unidad de almacenamiento.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, ToSchema, sqlx::FromRow)]
pub struct StorageSpecs {
    /// Interfaz de la unidad.
    #[schema(required = true)]
    pub interface: Option<String>,
    /// Formato físico de la unidad.
    #[schema(required = true)]
    pub form_factor: Option<String>,
}

/// Especificaciones propias de la categoría de la pieza.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[serde(untagged)]
pub enum ComponentSpecs {
    Cpu(CpuSpecs),
    Motherboard(MotherboardSpecs),
    Memory(MemorySpecs),
    Gpu(GpuSpecs),
    Case(CaseSpecs),
    Psu(PsuSpecs),
    Cooler(CoolerSpecs),
    Storage(StorageSpecs),
}

/// Campos que la fuente no trajo para una pieza.
pub(crate) trait MissingFields {
    fn missing_fields(&self) -> Vec<String>;
}

impl MissingFields for ComponentSpecs {
    fn missing_fields(&self) -> Vec<String> {
        match self {
            Self::Cpu(specs) => specs.missing_fields(),
            Self::Motherboard(specs) => specs.missing_fields(),
            Self::Memory(specs) => specs.missing_fields(),
            Self::Gpu(specs) => specs.missing_fields(),
            Self::Case(specs) => specs.missing_fields(),
            Self::Psu(specs) => specs.missing_fields(),
            Self::Cooler(specs) => specs.missing_fields(),
            Self::Storage(specs) => specs.missing_fields(),
        }
    }
}

macro_rules! missing_fields {
    ($specs:ty { $($field:ident),+ $(,)? }) => {
        impl MissingFields for $specs {
            fn missing_fields(&self) -> Vec<String> {
                let mut missing = Vec::new();
                $(
                    if self.$field.is_none() {
                        missing.push(stringify!($field).to_owned());
                    }
                )+
                missing
            }
        }
    };
}

missing_fields!(CpuSpecs {
    socket,
    tdp_w,
    integrated_graphics
});
missing_fields!(MotherboardSpecs {
    socket,
    memory_type,
    form_factor,
    memory_slots,
    max_memory_gb,
    m2_slots,
    sata_ports,
});
missing_fields!(MemorySpecs {
    memory_type,
    module_count,
    capacity_gb,
    speed_mhz,
    lighting,
});
missing_fields!(GpuSpecs {
    chip_manufacturer,
    length_mm,
    power_consumption_w,
});
missing_fields!(CaseSpecs {
    supported_motherboard_form_factors,
    max_gpu_length_mm,
    max_cooler_height_mm,
    supported_radiators_mm,
});
missing_fields!(PsuSpecs {
    wattage_w,
    efficiency_certification,
});
missing_fields!(CoolerSpecs {
    cooler_type,
    air_height_mm,
    radiator_size_mm,
    supported_sockets,
});
missing_fields!(StorageSpecs {
    interface,
    form_factor
});

/// Detalle completo de una pieza.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct ComponentDetail {
    /// Identificador de la pieza.
    pub id: i64,
    /// Categoría de la pieza.
    pub category: Category,
    /// Marca de la pieza.
    pub brand: String,
    /// Nombre comercial.
    pub name: String,
    /// Precio de referencia; `null` cuando la fuente no lo trae.
    pub reference_price: Option<f64>,
    /// Modelo 3D asignado; `null` hasta que se cierre el spec 1.7.
    pub model_key: Option<String>,
    /// Especificaciones propias de la categoría.
    pub specs: ComponentSpecs,
    /// Conectores de energía declarados (GPU y fuentes).
    pub power_connectors: Vec<PowerConnector>,
    /// Nombres de los campos que la fuente no trajo.
    pub missing_fields: Vec<String>,
    /// Cantidad de campos requeridos presentes y total.
    pub completeness: Completeness,
}

#[cfg(test)]
mod tests {
    use std::error::Error;

    use super::{CatalogQuery, Category, Completeness, CpuSpecs, MissingFields, Sort};

    fn filtro_base() -> CatalogQuery {
        CatalogQuery {
            category: Some("cpu".to_owned()),
            ..CatalogQuery::default()
        }
    }

    #[test]
    fn las_categorias_salen_de_la_base_sin_inventar() -> Result<(), Box<dyn Error>> {
        assert_eq!(Category::from_code("cpu"), Some(Category::Cpu));
        assert_eq!(
            Category::from_code("motherboard"),
            Some(Category::Motherboard)
        );
        assert_eq!(Category::from_code("storage"), Some(Category::Storage));
        assert_eq!(Category::from_code("gpu "), None);
        assert_eq!(Category::from_code("ram"), None);
        Ok(())
    }

    #[test]
    fn la_categoria_es_obligatoria() {
        let error = CatalogQuery::default().validate().err();
        assert_eq!(
            error.map(|body| body.code),
            Some("missing_category".to_owned())
        );
    }

    #[test]
    fn la_pagina_por_defecto_es_la_primera() -> Result<(), Box<dyn Error>> {
        let request = filtro_base().validate().map_err(|body| body.code)?;
        assert_eq!(request.page, 1);
        assert_eq!(request.page_size, 20);
        assert_eq!(request.offset, 0);
        assert_eq!(request.sort, Sort::Name);
        Ok(())
    }

    #[test]
    fn el_desplazamiento_sale_de_la_pagina() -> Result<(), Box<dyn Error>> {
        let mut query = filtro_base();
        query.page = Some("3".to_owned());
        query.page_size = Some("25".to_owned());
        let request = query.validate().map_err(|body| body.code)?;
        assert_eq!(request.offset, 50);
        Ok(())
    }

    #[test]
    fn rechaza_paginas_y_tamanos_fuera_de_rango() {
        let mut query = filtro_base();
        query.page = Some("0".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_page".to_owned())
        );

        let mut query = filtro_base();
        query.page_size = Some("101".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_page_size".to_owned())
        );

        let mut query = filtro_base();
        query.page = Some("999999999999999999".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_page".to_owned())
        );
    }

    #[test]
    fn rechaza_precios_negativos_y_rangos_invertidos() {
        let mut query = filtro_base();
        query.min_price = Some("-1".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_price".to_owned())
        );

        let mut query = filtro_base();
        query.min_price = Some("200".to_owned());
        query.max_price = Some("100".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_price_range".to_owned())
        );

        let mut query = filtro_base();
        query.min_price = Some("caro".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_min_price".to_owned())
        );
    }

    #[test]
    fn el_rendimiento_espera_al_spec_1_6() {
        let mut query = filtro_base();
        query.sort = Some("performance".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("sort_not_available".to_owned())
        );
    }

    #[test]
    fn el_filtro_de_compatibilidad_espera_al_spec_2_4() {
        let mut query = filtro_base();
        query.compatible = Some("true".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("filter_not_available".to_owned())
        );
    }

    #[test]
    fn el_filtro_de_compatibilidad_no_se_ignora_aunque_venga_en_blanco() {
        for value in ["   ", ""] {
            let mut query = filtro_base();
            query.compatible = Some(value.to_owned());
            assert_eq!(
                query.validate().err().map(|body| body.code),
                Some("filter_not_available".to_owned()),
                "compatible={value:?} no puede ignorarse en silencio"
            );
        }
    }

    #[test]
    fn socket_y_memoria_solo_aplican_a_su_categoria() {
        let mut query = filtro_base();
        query.socket = Some("am5".to_owned());
        assert!(query.validate().is_ok());

        let mut query = CatalogQuery {
            category: Some("gpu".to_owned()),
            ..CatalogQuery::default()
        };
        query.socket = Some("am5".to_owned());
        assert_eq!(
            query.validate().err().map(|body| body.code),
            Some("invalid_filter".to_owned())
        );

        let mut query = CatalogQuery {
            category: Some("memory".to_owned()),
            ..CatalogQuery::default()
        };
        query.memory_type = Some("ddr5".to_owned());
        assert!(query.validate().is_ok());
    }

    #[test]
    fn los_faltantes_se_nombran_por_campo() {
        let specs = CpuSpecs {
            socket: Some("am5".to_owned()),
            tdp_w: None,
            integrated_graphics: None,
        };
        assert_eq!(
            specs.missing_fields(),
            vec!["tdp_w".to_owned(), "integrated_graphics".to_owned()]
        );
    }

    #[test]
    fn completitud_usa_faltantes_reales_y_requeridos_por_categoria() {
        let completeness = Completeness::from_missing(Category::Cpu, 2);
        assert_eq!(completeness.present, 3);
        assert_eq!(completeness.total, 5);

        let gpu = Completeness::from_missing(Category::Gpu, 4);
        assert_eq!(gpu.present, 2);
        assert_eq!(gpu.total, 6);
    }
}
