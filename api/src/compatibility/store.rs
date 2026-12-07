//! Consultas del validador de compatibilidad (spec 2.4).
//!
//! Carga las piezas y sus especificaciones desde PostgreSQL; el cálculo de las
//! reglas vive en `rules`. Ningún dato de piezas queda en el código.

use std::{collections::BTreeMap, fmt};

use sqlx::{PgPool, Row, postgres::PgRow};

use crate::catalog::Category;
use crate::configurations::NewLine;

use super::{
    consumption::{Medians, median_cooler_w},
    model::CompatibilityReport,
    rules::{
        Case, Connectors, Cooler, Cpu, Gpu, Memory, Motherboard, Parts, Psu, Storage, evaluate,
    },
};

/// Falla al cargar una configuración para el validador.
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

/// Evalúa una lista de piezas sin guardarla.
pub(super) async fn evaluate_lines(
    db: &PgPool,
    lines: &[NewLine],
) -> Result<CompatibilityReport, StoreError> {
    let (parts, connectors) = load(db, lines).await?;
    let medians = load_medians(db).await?;
    Ok(evaluate(&parts, &connectors, &medians))
}

/// Evalúa una configuración guardada por su enlace público.
pub(super) async fn evaluate_saved(
    db: &PgPool,
    public_id: &str,
) -> Result<Option<CompatibilityReport>, StoreError> {
    let Some(lines) = lines_for_public_id(db, public_id).await? else {
        return Ok(None);
    };
    let (parts, connectors) = load(db, &lines).await?;
    let medians = load_medians(db).await?;
    Ok(Some(evaluate(&parts, &connectors, &medians)))
}

/// Líneas de una configuración guardada; `None` si el enlace no existe.
async fn lines_for_public_id(
    db: &PgPool,
    public_id: &str,
) -> Result<Option<Vec<NewLine>>, StoreError> {
    let configuration: Option<i64> =
        sqlx::query_scalar("SELECT id FROM configurations WHERE public_id = $1::uuid")
            .bind(public_id)
            .fetch_optional(db)
            .await?;
    let Some(configuration) = configuration else {
        return Ok(None);
    };

    let rows = sqlx::query(
        "SELECT category, component_id, quantity \
         FROM configuration_components WHERE configuration_id = $1",
    )
    .bind(configuration)
    .fetch_all(db)
    .await?;

    let mut lines = Vec::with_capacity(rows.len());
    for row in &rows {
        let code: String = row.try_get("category")?;
        let category =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        lines.push(NewLine {
            category,
            component_id: row.try_get("component_id")?,
            quantity: row.try_get("quantity")?,
        });
    }
    Ok(Some(lines))
}

/// Carga las piezas y sus conectores. Valida existencia y categoría.
async fn load(db: &PgPool, lines: &[NewLine]) -> Result<(Parts, Connectors), StoreError> {
    if lines.is_empty() {
        return Ok((Parts::default(), Connectors::new()));
    }

    let ids: Vec<i64> = lines.iter().map(|line| line.component_id).collect();
    let rows = sqlx::query(
        "SELECT c.id, c.category, c.name, \
         cpu.socket AS cpu_socket, cpu.tdp_w, cpu.integrated_graphics, \
         mb.socket AS mb_socket, mb.memory_type AS mb_memory_type, \
         mb.form_factor AS mb_form_factor, mb.memory_slots, mb.max_memory_gb, \
         mb.m2_slots, mb.sata_ports, \
         mem.memory_type AS mem_memory_type, mem.module_count, mem.capacity_gb, \
         gpu.length_mm, gpu.power_consumption_w, \
         kas.supported_motherboard_form_factors, kas.max_gpu_length_mm, \
         kas.max_cooler_height_mm, kas.supported_radiators_mm, \
         psu.wattage_w, \
         cooler.cooler_type, cooler.air_height_mm, cooler.radiator_size_mm, \
         cooler.supported_sockets, \
         storage.interface AS storage_interface, \
         storage.form_factor AS storage_form_factor \
         FROM components c \
         LEFT JOIN cpu_specs cpu ON cpu.component_id = c.id \
         LEFT JOIN motherboard_specs mb ON mb.component_id = c.id \
         LEFT JOIN memory_specs mem ON mem.component_id = c.id \
         LEFT JOIN gpu_specs gpu ON gpu.component_id = c.id \
         LEFT JOIN case_specs kas ON kas.component_id = c.id \
         LEFT JOIN psu_specs psu ON psu.component_id = c.id \
         LEFT JOIN cooler_specs cooler ON cooler.component_id = c.id \
         LEFT JOIN storage_specs storage ON storage.component_id = c.id \
         WHERE c.id = ANY($1)",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;

    let mut by_id: BTreeMap<i64, (Category, &PgRow)> = BTreeMap::new();
    for row in &rows {
        let code: String = row.try_get("category")?;
        let category =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        by_id.insert(row.try_get("id")?, (category, row));
    }

    let mut parts = Parts::default();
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
        insert_part(&mut parts, line, row)?;
    }

    let connector_rows = sqlx::query(
        "SELECT component_id, connector_type, quantity \
         FROM component_power_connectors WHERE component_id = ANY($1)",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;

    let mut connectors = Connectors::new();
    for row in &connector_rows {
        let component_id: i64 = row.try_get("component_id")?;
        let connector_type: String = row.try_get("connector_type")?;
        let quantity: i16 = row.try_get("quantity")?;
        connectors
            .entry(component_id)
            .or_default()
            .push((connector_type, quantity));
    }

    Ok((parts, connectors))
}

/// Medianas reales del catálogo para estimar consumos sin dato (spec 2.5).
///
/// Se calculan en PostgreSQL sobre los datos cargados; nunca se escribe un
/// valor de pieza en el código. La mediana de coolers se deriva de cuántos hay
/// de cada tipo para no repetir en SQL los consumos de la fórmula.
async fn load_medians(db: &PgPool) -> Result<Medians, StoreError> {
    let row = sqlx::query(
        "SELECT \
         (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY tdp_w) \
          FROM cpu_specs WHERE tdp_w IS NOT NULL) AS cpu_w, \
         (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY power_consumption_w) \
          FROM gpu_specs WHERE power_consumption_w IS NOT NULL) AS gpu_w, \
         (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY module_count) \
          FROM memory_specs WHERE module_count IS NOT NULL) AS memory_modules, \
         (SELECT count(*) FROM cooler_specs WHERE cooler_type = 'air') AS air_coolers, \
         (SELECT count(*) FROM cooler_specs WHERE cooler_type = 'liquid') AS liquid_coolers",
    )
    .fetch_one(db)
    .await?;

    let cpu_w: Option<f64> = row.try_get("cpu_w")?;
    let gpu_w: Option<f64> = row.try_get("gpu_w")?;
    let memory_modules: Option<f64> = row.try_get("memory_modules")?;
    let air_coolers: i64 = row.try_get("air_coolers")?;
    let liquid_coolers: i64 = row.try_get("liquid_coolers")?;

    Ok(Medians {
        cpu_w: round_median(cpu_w),
        gpu_w: round_median(gpu_w),
        memory_modules: round_median(memory_modules),
        cooler_w: median_cooler_w(air_coolers, liquid_coolers),
    })
}

/// Redondea la mediana al vatio o módulo entero más cercano.
fn round_median(value: Option<f64>) -> Option<i64> {
    value
        .filter(|value| value.is_finite())
        .map(|value| value.round() as i64)
}

fn insert_part(parts: &mut Parts, line: &NewLine, row: &PgRow) -> Result<(), StoreError> {
    let id = line.component_id;
    let name: String = row.try_get("name")?;

    match line.category {
        Category::Cpu => {
            parts.cpu = Some(Cpu {
                id,
                name,
                socket: row.try_get("cpu_socket")?,
                tdp_w: row.try_get("tdp_w")?,
                integrated_graphics: row.try_get("integrated_graphics")?,
            });
        }
        Category::Motherboard => {
            parts.motherboard = Some(Motherboard {
                id,
                name,
                socket: row.try_get("mb_socket")?,
                memory_type: row.try_get("mb_memory_type")?,
                form_factor: row.try_get("mb_form_factor")?,
                memory_slots: row.try_get("memory_slots")?,
                max_memory_gb: row.try_get("max_memory_gb")?,
                m2_slots: row.try_get("m2_slots")?,
                sata_ports: row.try_get("sata_ports")?,
            });
        }
        Category::Memory => {
            parts.memory = Some(Memory {
                id,
                name,
                quantity: line.quantity,
                memory_type: row.try_get("mem_memory_type")?,
                module_count: row.try_get("module_count")?,
                capacity_gb: row.try_get("capacity_gb")?,
            });
        }
        Category::Gpu => {
            parts.gpu = Some(Gpu {
                id,
                name,
                length_mm: row.try_get("length_mm")?,
                power_consumption_w: row.try_get("power_consumption_w")?,
            });
        }
        Category::Case => {
            parts.case = Some(Case {
                id,
                name,
                supported_motherboard_form_factors: row
                    .try_get("supported_motherboard_form_factors")?,
                max_gpu_length_mm: row.try_get("max_gpu_length_mm")?,
                max_cooler_height_mm: row.try_get("max_cooler_height_mm")?,
                supported_radiators_mm: row.try_get("supported_radiators_mm")?,
            });
        }
        Category::Psu => {
            parts.psu = Some(Psu {
                id,
                name,
                wattage_w: row.try_get("wattage_w")?,
            });
        }
        Category::Cooler => {
            parts.cooler = Some(Cooler {
                id,
                name,
                cooler_type: row.try_get("cooler_type")?,
                air_height_mm: row.try_get("air_height_mm")?,
                radiator_size_mm: row.try_get("radiator_size_mm")?,
                supported_sockets: row.try_get("supported_sockets")?,
            });
        }
        Category::Storage => {
            parts.storage.push(Storage {
                id,
                name,
                quantity: line.quantity,
                interface: row.try_get("storage_interface")?,
                form_factor: row.try_get("storage_form_factor")?,
            });
        }
    }

    Ok(())
}
