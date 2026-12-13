//! Consultas del catálogo (spec 2.2).

use std::fmt;

use sqlx::{PgPool, Postgres, QueryBuilder, Row, postgres::PgRow};

use super::model::{
    CaseSpecs, Category, Completeness, ComponentDetail, ComponentSpecs, ComponentSummary,
    CoolerSpecs, CpuSpecs, GpuSpecs, KeySpec, KeySpecValue, ListRequest, MemorySpecs,
    MissingFields, MotherboardSpecs, Order, PowerConnector, PsuSpecs, Sort, StorageSpecs,
};

/// Falla al leer el catálogo.
#[derive(Debug)]
pub(super) enum StoreError {
    /// PostgreSQL no respondió o devolvió un dato inesperado.
    Sqlx(sqlx::Error),
    /// La base trae una categoría que el código no conoce.
    UnknownCategory(String),
    /// Una fila de especificaciones no pudo convertirse a su tipo conocido.
    Data(String),
}

impl fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlx(failure) => write!(formatter, "error de PostgreSQL: {failure}"),
            Self::UnknownCategory(code) => {
                write!(formatter, "categoría desconocida en la base: {code}")
            }
            Self::Data(message) => write!(formatter, "especificaciones inválidas: {message}"),
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Sqlx(failure) => Some(failure),
            Self::UnknownCategory(_) => None,
            Self::Data(_) => None,
        }
    }
}

impl From<sqlx::Error> for StoreError {
    fn from(failure: sqlx::Error) -> Self {
        Self::Sqlx(failure)
    }
}

/// Una página del listado y el total de piezas que cumplen los filtros.
pub(super) async fn page(
    db: &PgPool,
    request: &ListRequest,
) -> Result<(i64, Vec<ComponentSummary>), StoreError> {
    let total = count(db, request).await?;
    let items = summaries(db, request).await?;
    Ok((total, items))
}

async fn count(db: &PgPool, request: &ListRequest) -> Result<i64, StoreError> {
    let mut query = QueryBuilder::<Postgres>::new("SELECT COUNT(*)");
    push_filters(&mut query, request);

    let total = query.build_query_scalar().fetch_one(db).await?;
    Ok(total)
}

async fn summaries(
    db: &PgPool,
    request: &ListRequest,
) -> Result<Vec<ComponentSummary>, StoreError> {
    let mut query = QueryBuilder::<Postgres>::new(
        "SELECT c.id, c.category, c.brand, c.name, \
         c.reference_price::double precision AS reference_price, c.model_key, \
         to_jsonb(sp)::text AS specs_data, \
         EXISTS (SELECT 1 FROM component_power_connectors pc WHERE pc.component_id = c.id) AS has_connectors, ",
    );
    query.push(key_columns(request.category));
    push_filters(&mut query, request);
    push_order(&mut query, request);

    let rows = query.build().fetch_all(db).await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(summary_from_row(row)?);
    }
    Ok(items)
}

fn summary_from_row(row: &PgRow) -> Result<ComponentSummary, StoreError> {
    let code: String = row.try_get("category")?;
    let category =
        Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;

    let specs = specs_from_row(row, category)?;
    let missing = specs.missing_fields().len()
        + usize::from(row.try_get::<Option<String>, _>("model_key")?.is_none())
        + usize::from(row.try_get::<Option<f64>, _>("reference_price")?.is_none())
        + usize::from(
            matches!(category, Category::Gpu | Category::Psu)
                && !row.try_get::<bool, _>("has_connectors")?,
        );
    Ok(ComponentSummary {
        id: row.try_get("id")?,
        category,
        brand: row.try_get("brand")?,
        name: row.try_get("name")?,
        reference_price: row.try_get("reference_price")?,
        model_key: row.try_get("model_key")?,
        key_specs: key_specs_from_row(row, category)?,
        completeness: Some(Completeness::from_missing(category, missing)),
    })
}

fn specs_from_row(row: &PgRow, category: Category) -> Result<ComponentSpecs, StoreError> {
    let data: Option<String> = row.try_get("specs_data")?;
    Ok(match (category, data) {
        (Category::Cpu, Some(json)) => ComponentSpecs::Cpu(parse_specs(&json)?),
        (Category::Motherboard, Some(json)) => ComponentSpecs::Motherboard(parse_specs(&json)?),
        (Category::Memory, Some(json)) => ComponentSpecs::Memory(parse_specs(&json)?),
        (Category::Gpu, Some(json)) => ComponentSpecs::Gpu(parse_specs(&json)?),
        (Category::Case, Some(json)) => ComponentSpecs::Case(parse_specs(&json)?),
        (Category::Psu, Some(json)) => ComponentSpecs::Psu(parse_specs(&json)?),
        (Category::Cooler, Some(json)) => ComponentSpecs::Cooler(parse_specs(&json)?),
        (Category::Storage, Some(json)) => ComponentSpecs::Storage(parse_specs(&json)?),
        (Category::Cpu, None) => ComponentSpecs::Cpu(CpuSpecs::default()),
        (Category::Motherboard, None) => ComponentSpecs::Motherboard(MotherboardSpecs::default()),
        (Category::Memory, None) => ComponentSpecs::Memory(MemorySpecs::default()),
        (Category::Gpu, None) => ComponentSpecs::Gpu(GpuSpecs::default()),
        (Category::Case, None) => ComponentSpecs::Case(CaseSpecs::default()),
        (Category::Psu, None) => ComponentSpecs::Psu(PsuSpecs::default()),
        (Category::Cooler, None) => ComponentSpecs::Cooler(CoolerSpecs::default()),
        (Category::Storage, None) => ComponentSpecs::Storage(StorageSpecs::default()),
    })
}

fn parse_specs<T: serde::de::DeserializeOwned>(json: &str) -> Result<T, StoreError> {
    serde_json::from_str(json).map_err(|error| StoreError::Data(error.to_string()))
}

fn push_filters(query: &mut QueryBuilder<Postgres>, request: &ListRequest) {
    query.push(" FROM components c");
    query.push(specs_join(request.category));
    query.push(" WHERE c.category = ");
    query.push_bind(request.category.as_str());

    if let Some(term) = &request.search {
        let pattern = like_pattern(term);
        query.push(" AND (c.name ILIKE ");
        query.push_bind(pattern.clone());
        query.push(r" ESCAPE '\' OR c.brand ILIKE ");
        query.push_bind(pattern);
        query.push(r" ESCAPE '\')");
    }

    if let Some(brand) = &request.brand {
        query.push(" AND lower(c.brand) = lower(");
        query.push_bind(brand);
        query.push(")");
    }

    if let Some(socket) = &request.socket {
        query.push(" AND lower(sp.socket) = lower(");
        query.push_bind(socket);
        query.push(")");
    }

    if let Some(memory_type) = &request.memory_type {
        query.push(" AND lower(sp.memory_type) = lower(");
        query.push_bind(memory_type);
        query.push(")");
    }

    if let Some(minimum) = request.min_price {
        query.push(" AND c.reference_price::double precision >= ");
        query.push_bind(minimum);
    }

    if let Some(maximum) = request.max_price {
        query.push(" AND c.reference_price::double precision <= ");
        query.push_bind(maximum);
    }
}

/// Une la tabla de especificaciones de la categoría en la misma consulta.
fn specs_join(category: Category) -> &'static str {
    match category {
        Category::Cpu => " LEFT JOIN cpu_specs sp ON sp.component_id = c.id",
        Category::Motherboard => " LEFT JOIN motherboard_specs sp ON sp.component_id = c.id",
        Category::Memory => " LEFT JOIN memory_specs sp ON sp.component_id = c.id",
        Category::Gpu => " LEFT JOIN gpu_specs sp ON sp.component_id = c.id",
        Category::Case => " LEFT JOIN case_specs sp ON sp.component_id = c.id",
        Category::Psu => " LEFT JOIN psu_specs sp ON sp.component_id = c.id",
        Category::Cooler => " LEFT JOIN cooler_specs sp ON sp.component_id = c.id",
        Category::Storage => " LEFT JOIN storage_specs sp ON sp.component_id = c.id",
    }
}

/// Columnas de las especificaciones clave que se piden al listado.
fn key_columns(category: Category) -> &'static str {
    match category {
        Category::Cpu => "sp.socket, sp.tdp_w, sp.integrated_graphics",
        Category::Motherboard => "sp.socket, sp.memory_type, sp.form_factor, sp.memory_slots",
        Category::Memory => "sp.memory_type, sp.capacity_gb, sp.speed_mhz, sp.module_count",
        Category::Gpu => "sp.chip_manufacturer, sp.length_mm, sp.power_consumption_w",
        Category::Case => {
            "sp.supported_motherboard_form_factors, sp.max_gpu_length_mm, \
             sp.max_cooler_height_mm, sp.supported_radiators_mm"
        }
        Category::Psu => "sp.wattage_w, sp.efficiency_certification",
        Category::Cooler => {
            "sp.cooler_type, sp.air_height_mm, sp.radiator_size_mm, sp.supported_sockets"
        }
        Category::Storage => "sp.interface, sp.form_factor",
    }
}

fn key_specs_from_row(row: &PgRow, category: Category) -> Result<Vec<KeySpec>, StoreError> {
    let mut specs = Vec::with_capacity(4);
    match category {
        Category::Cpu => {
            push_text(&mut specs, "socket", row.try_get("socket")?);
            push_integer(&mut specs, "tdp_w", row.try_get::<Option<i32>, _>("tdp_w")?);
            push_text(
                &mut specs,
                "integrated_graphics",
                row.try_get("integrated_graphics")?,
            );
        }
        Category::Motherboard => {
            push_text(&mut specs, "socket", row.try_get("socket")?);
            push_text(&mut specs, "memory_type", row.try_get("memory_type")?);
            push_text(&mut specs, "form_factor", row.try_get("form_factor")?);
            push_integer(
                &mut specs,
                "memory_slots",
                row.try_get::<Option<i16>, _>("memory_slots")?,
            );
        }
        Category::Memory => {
            push_text(&mut specs, "memory_type", row.try_get("memory_type")?);
            push_integer(
                &mut specs,
                "capacity_gb",
                row.try_get::<Option<i32>, _>("capacity_gb")?,
            );
            push_integer(
                &mut specs,
                "speed_mhz",
                row.try_get::<Option<i32>, _>("speed_mhz")?,
            );
            push_integer(
                &mut specs,
                "module_count",
                row.try_get::<Option<i16>, _>("module_count")?,
            );
        }
        Category::Gpu => {
            push_text(
                &mut specs,
                "chip_manufacturer",
                row.try_get("chip_manufacturer")?,
            );
            push_integer(
                &mut specs,
                "length_mm",
                row.try_get::<Option<i32>, _>("length_mm")?,
            );
            push_integer(
                &mut specs,
                "power_consumption_w",
                row.try_get::<Option<i32>, _>("power_consumption_w")?,
            );
        }
        Category::Case => {
            push_texts(
                &mut specs,
                "supported_motherboard_form_factors",
                row.try_get::<Option<Vec<String>>, _>("supported_motherboard_form_factors")?,
            );
            push_integer(
                &mut specs,
                "max_gpu_length_mm",
                row.try_get::<Option<i32>, _>("max_gpu_length_mm")?,
            );
            push_integer(
                &mut specs,
                "max_cooler_height_mm",
                row.try_get::<Option<i32>, _>("max_cooler_height_mm")?,
            );
            push_integers(
                &mut specs,
                "supported_radiators_mm",
                row.try_get::<Option<Vec<i32>>, _>("supported_radiators_mm")?,
            );
        }
        Category::Psu => {
            push_integer(
                &mut specs,
                "wattage_w",
                row.try_get::<Option<i32>, _>("wattage_w")?,
            );
            push_text(
                &mut specs,
                "efficiency_certification",
                row.try_get("efficiency_certification")?,
            );
        }
        Category::Cooler => {
            push_text(&mut specs, "cooler_type", row.try_get("cooler_type")?);
            push_integer(
                &mut specs,
                "air_height_mm",
                row.try_get::<Option<i32>, _>("air_height_mm")?,
            );
            push_integer(
                &mut specs,
                "radiator_size_mm",
                row.try_get::<Option<i32>, _>("radiator_size_mm")?,
            );
            push_texts(
                &mut specs,
                "supported_sockets",
                row.try_get::<Option<Vec<String>>, _>("supported_sockets")?,
            );
        }
        Category::Storage => {
            push_text(&mut specs, "interface", row.try_get("interface")?);
            push_text(&mut specs, "form_factor", row.try_get("form_factor")?);
        }
    }
    Ok(specs)
}

fn push_text(specs: &mut Vec<KeySpec>, field: &str, value: Option<String>) {
    if let Some(value) = value {
        specs.push(KeySpec {
            field: field.to_owned(),
            value: KeySpecValue::Text(value),
        });
    }
}

fn push_integer<T: Into<i64>>(specs: &mut Vec<KeySpec>, field: &str, value: Option<T>) {
    if let Some(value) = value {
        specs.push(KeySpec {
            field: field.to_owned(),
            value: KeySpecValue::Integer(value.into()),
        });
    }
}

fn push_texts(specs: &mut Vec<KeySpec>, field: &str, value: Option<Vec<String>>) {
    if let Some(value) = value {
        specs.push(KeySpec {
            field: field.to_owned(),
            value: KeySpecValue::Texts(value),
        });
    }
}

fn push_integers(specs: &mut Vec<KeySpec>, field: &str, value: Option<Vec<i32>>) {
    if let Some(value) = value {
        specs.push(KeySpec {
            field: field.to_owned(),
            value: KeySpecValue::Integers(value),
        });
    }
}

fn push_order(query: &mut QueryBuilder<Postgres>, request: &ListRequest) {
    // Las piezas con precio siempre van primero y las que no lo tienen al
    // final, sea cual sea el orden elegido. `NULL` es ausencia de dato; un
    // precio 0 es válido y cuenta como precio.
    query.push(" ORDER BY (c.reference_price IS NULL) ASC");
    match (request.sort, request.order) {
        (Sort::Name, Order::Asc) => query.push(", lower(c.name) ASC, c.id ASC"),
        (Sort::Name, Order::Desc) => query.push(", lower(c.name) DESC, c.id DESC"),
        (Sort::Price, Order::Asc) => {
            query.push(", c.reference_price ASC, lower(c.name) ASC, c.id ASC")
        }
        (Sort::Price, Order::Desc) => {
            query.push(", c.reference_price DESC, lower(c.name) ASC, c.id ASC")
        }
    };

    query.push(" LIMIT ");
    query.push_bind(request.page_size);
    query.push(" OFFSET ");
    query.push_bind(request.offset);
}

/// Escapa los comodines de `LIKE` para que el texto se busque literalmente.
fn like_pattern(term: &str) -> String {
    let mut pattern = String::with_capacity(term.len() + 2);
    pattern.push('%');
    for character in term.chars() {
        if matches!(character, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(character);
    }
    pattern.push('%');
    pattern
}

/// Detalle de una pieza; `None` si el identificador no existe.
pub(super) async fn detail(db: &PgPool, id: i64) -> Result<Option<ComponentDetail>, StoreError> {
    let row = sqlx::query(
        "SELECT id, category, brand, name, \
         reference_price::double precision AS reference_price, model_key \
         FROM components WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;

    let Some(row) = row else {
        return Ok(None);
    };

    let code: String = row.try_get("category")?;
    let category = Category::from_code(&code).ok_or(StoreError::UnknownCategory(code))?;
    let brand: String = row.try_get("brand")?;
    let name: String = row.try_get("name")?;
    let reference_price: Option<f64> = row.try_get("reference_price")?;
    let model_key: Option<String> = row.try_get("model_key")?;

    let specs = fetch_specs(db, category, id).await?;
    let mut missing_fields = Vec::new();
    if model_key.is_none() {
        missing_fields.push("model_key".to_owned());
    }
    if reference_price.is_none() {
        missing_fields.push("reference_price".to_owned());
    }
    missing_fields.extend(specs.missing_fields());

    let power_connectors = match category {
        Category::Gpu | Category::Psu => fetch_connectors(db, id).await?,
        _ => Vec::new(),
    };
    // La fuente no distingue "no necesita conectores" de "no los declaró": sin
    // filas el dato es desconocido y no puede leerse como compatible.
    if matches!(category, Category::Gpu | Category::Psu) && power_connectors.is_empty() {
        missing_fields.push("power_connectors".to_owned());
    }

    let completeness = Completeness::from_missing(category, missing_fields.len());
    Ok(Some(ComponentDetail {
        id,
        category,
        brand,
        name,
        reference_price,
        model_key,
        specs,
        power_connectors,
        missing_fields,
        completeness,
    }))
}

async fn fetch_specs(
    db: &PgPool,
    category: Category,
    id: i64,
) -> Result<ComponentSpecs, StoreError> {
    let specs = match category {
        Category::Cpu => ComponentSpecs::Cpu(
            sqlx::query_as::<_, CpuSpecs>(
                "SELECT socket, tdp_w, integrated_graphics \
                 FROM cpu_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Motherboard => ComponentSpecs::Motherboard(
            sqlx::query_as::<_, MotherboardSpecs>(
                "SELECT socket, memory_type, form_factor, memory_slots, max_memory_gb, \
                 m2_slots, sata_ports FROM motherboard_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Memory => ComponentSpecs::Memory(
            sqlx::query_as::<_, MemorySpecs>(
                "SELECT memory_type, module_count, capacity_gb, speed_mhz, lighting \
                 FROM memory_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Gpu => ComponentSpecs::Gpu(
            sqlx::query_as::<_, GpuSpecs>(
                "SELECT chip_manufacturer, length_mm, power_consumption_w \
                 FROM gpu_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Case => ComponentSpecs::Case(
            sqlx::query_as::<_, CaseSpecs>(
                "SELECT supported_motherboard_form_factors, max_gpu_length_mm, \
                 max_cooler_height_mm, supported_radiators_mm \
                 FROM case_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Psu => ComponentSpecs::Psu(
            sqlx::query_as::<_, PsuSpecs>(
                "SELECT wattage_w, efficiency_certification \
                 FROM psu_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Cooler => ComponentSpecs::Cooler(
            sqlx::query_as::<_, CoolerSpecs>(
                "SELECT cooler_type, air_height_mm, radiator_size_mm, supported_sockets \
                 FROM cooler_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
        Category::Storage => ComponentSpecs::Storage(
            sqlx::query_as::<_, StorageSpecs>(
                "SELECT interface, form_factor FROM storage_specs WHERE component_id = $1",
            )
            .bind(id)
            .fetch_optional(db)
            .await?
            .unwrap_or_default(),
        ),
    };

    Ok(specs)
}

async fn fetch_connectors(db: &PgPool, id: i64) -> Result<Vec<PowerConnector>, StoreError> {
    let connectors = sqlx::query_as::<_, PowerConnector>(
        "SELECT connector_type, quantity FROM component_power_connectors \
         WHERE component_id = $1 ORDER BY connector_type",
    )
    .bind(id)
    .fetch_all(db)
    .await?;
    Ok(connectors)
}

#[cfg(test)]
mod tests {
    use super::like_pattern;

    #[test]
    fn la_busqueda_escapa_los_comodines() {
        assert_eq!(like_pattern("100%"), "%100\\%%");
        assert_eq!(like_pattern("a_b"), "%a\\_b%");
        assert_eq!(like_pattern("c\\d"), "%c\\\\d%");
        assert_eq!(like_pattern("ryzen"), "%ryzen%");
    }
}
