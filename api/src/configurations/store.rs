//! Consultas de configuraciones (spec 2.3).

use std::{collections::HashMap, fmt};

use sqlx::{PgPool, Row};

use crate::catalog::{Category, ComponentSummary};

use super::model::{
    Configuration, ConfigurationComponent, ConfigurationPreview, ConfigurationSummary,
    CreateRequest, category_order,
};

/// Falla al guardar o leer una configuración.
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
    /// La configuración no existe.
    NotFound,
}

impl fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlx(failure) => write!(formatter, "error de PostgreSQL: {failure}"),
            Self::UnknownCategory(code) => {
                write!(formatter, "categoría desconocida en la base: {code}")
            }
            Self::Invalid { code, .. } => write!(formatter, "petición inválida: {code}"),
            Self::NotFound => write!(formatter, "la configuración no existe"),
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Sqlx(failure) => Some(failure),
            Self::UnknownCategory(_) | Self::Invalid { .. } | Self::NotFound => None,
        }
    }
}

impl From<sqlx::Error> for StoreError {
    fn from(failure: sqlx::Error) -> Self {
        Self::Sqlx(failure)
    }
}

/// Guarda una configuración y devuelve su enlace público con el resumen.
pub(super) async fn create(
    db: &PgPool,
    request: &CreateRequest,
) -> Result<Configuration, StoreError> {
    let mut transaction = db.begin().await?;

    for line in &request.lines {
        let code: Option<String> =
            sqlx::query_scalar("SELECT category FROM components WHERE id = $1")
                .bind(line.component_id)
                .fetch_optional(&mut *transaction)
                .await?;
        let Some(code) = code else {
            return Err(StoreError::Invalid {
                code: "unknown_component",
                message: "La pieza indicada no existe en el catálogo.",
            });
        };
        let actual =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        if actual != line.category {
            return Err(StoreError::Invalid {
                code: "component_category_mismatch",
                message: "La pieza no pertenece a la categoría indicada.",
            });
        }
    }

    let (configuration_id, public_id): (i64, String) =
        sqlx::query_as("INSERT INTO configurations DEFAULT VALUES RETURNING id, public_id::text")
            .fetch_one(&mut *transaction)
            .await?;

    for line in &request.lines {
        sqlx::query(
            "INSERT INTO configuration_components \
             (configuration_id, category, component_id, quantity) VALUES ($1, $2, $3, $4)",
        )
        .bind(configuration_id)
        .bind(line.category.as_str())
        .bind(line.component_id)
        .bind(line.quantity)
        .execute(&mut *transaction)
        .await?;
    }

    transaction.commit().await?;

    read(db, &public_id).await?.ok_or(StoreError::NotFound)
}

/// Consulta las piezas y calcula el resumen sin crear filas persistentes.
pub(super) async fn preview(
    db: &PgPool,
    request: &CreateRequest,
) -> Result<ConfigurationPreview, StoreError> {
    let ids = request
        .lines
        .iter()
        .map(|line| line.component_id)
        .collect::<Vec<_>>();
    let rows = sqlx::query(
        "SELECT c.id, c.category, c.brand, c.name, \
         c.reference_price::double precision AS reference_price, c.model_key, \
         ms.module_count AS kit_module_count, \
         COALESCE(cs.tdp_w, gs.power_consumption_w) AS consumption_w \
         FROM components c \
         LEFT JOIN memory_specs ms ON ms.component_id = c.id \
         LEFT JOIN cpu_specs cs ON cs.component_id = c.id \
         LEFT JOIN gpu_specs gs ON gs.component_id = c.id \
         WHERE c.id = ANY($1)",
    )
    .bind(ids)
    .fetch_all(db)
    .await?;

    let mut rows_by_id = HashMap::with_capacity(rows.len());
    for row in rows {
        rows_by_id.insert(row.try_get::<i64, _>("id")?, row);
    }

    let mut entries = Vec::with_capacity(request.lines.len());
    for line in &request.lines {
        let Some(row) = rows_by_id.remove(&line.component_id) else {
            return Err(StoreError::Invalid {
                code: "unknown_component",
                message: "La pieza indicada no existe en el catálogo.",
            });
        };
        let code: String = row.try_get("category")?;
        let actual =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        if actual != line.category {
            return Err(StoreError::Invalid {
                code: "component_category_mismatch",
                message: "La pieza no pertenece a la categoría indicada.",
            });
        }

        let quantity = line.quantity;
        let kit_module_count: Option<i16> = row.try_get("kit_module_count")?;
        let modules = if matches!(actual, Category::Memory) {
            kit_module_count.map(|count| i32::from(count) * i32::from(quantity))
        } else {
            None
        };
        let component = ComponentSummary {
            id: row.try_get("id")?,
            category: actual,
            brand: row.try_get("brand")?,
            name: row.try_get("name")?,
            reference_price: row.try_get("reference_price")?,
            model_key: row.try_get("model_key")?,
            // El listado del catálogo es quien expone las especificaciones clave.
            key_specs: Vec::new(),
            completeness: None,
        };
        entries.push((
            ConfigurationComponent {
                category: actual,
                component,
                quantity,
                modules,
            },
            row.try_get("consumption_w")?,
        ));
    }

    let (components, summary) = summarize(entries);
    Ok(ConfigurationPreview {
        components,
        summary,
    })
}

/// Copia una configuración existente en una nueva con otro enlace público.
pub(super) async fn duplicate(
    db: &PgPool,
    public_id: &str,
) -> Result<Option<Configuration>, StoreError> {
    let mut transaction = db.begin().await?;

    let source: Option<i64> =
        sqlx::query_scalar("SELECT id FROM configurations WHERE public_id = $1::uuid")
            .bind(public_id)
            .fetch_optional(&mut *transaction)
            .await?;
    let Some(source) = source else {
        return Ok(None);
    };

    let (configuration_id, copy_public_id): (i64, String) =
        sqlx::query_as("INSERT INTO configurations DEFAULT VALUES RETURNING id, public_id::text")
            .fetch_one(&mut *transaction)
            .await?;

    sqlx::query(
        "INSERT INTO configuration_components \
         (configuration_id, category, component_id, quantity) \
         SELECT $1, category, component_id, quantity \
         FROM configuration_components WHERE configuration_id = $2",
    )
    .bind(configuration_id)
    .bind(source)
    .execute(&mut *transaction)
    .await?;

    transaction.commit().await?;

    read(db, &copy_public_id).await
}

/// Lee una configuración por su enlace público; `None` si no existe.
pub(super) async fn read(
    db: &PgPool,
    public_id: &str,
) -> Result<Option<Configuration>, StoreError> {
    let Some(configuration_id): Option<i64> =
        sqlx::query_scalar("SELECT id FROM configurations WHERE public_id = $1::uuid")
            .bind(public_id)
            .fetch_optional(db)
            .await?
    else {
        return Ok(None);
    };

    let rows = sqlx::query(
        "SELECT cc.category, cc.quantity, c.id, c.brand, c.name, \
         c.reference_price::double precision AS reference_price, c.model_key, \
         ms.module_count AS kit_module_count, \
         COALESCE(cs.tdp_w, gs.power_consumption_w) AS consumption_w \
         FROM configuration_components cc \
         JOIN components c ON c.id = cc.component_id \
         LEFT JOIN memory_specs ms ON ms.component_id = c.id \
         LEFT JOIN cpu_specs cs ON cs.component_id = c.id \
         LEFT JOIN gpu_specs gs ON gs.component_id = c.id \
         WHERE cc.configuration_id = $1",
    )
    .bind(configuration_id)
    .fetch_all(db)
    .await?;

    let mut entries = Vec::with_capacity(rows.len());
    for row in &rows {
        let code: String = row.try_get("category")?;
        let category =
            Category::from_code(&code).ok_or_else(|| StoreError::UnknownCategory(code.clone()))?;
        let quantity: i16 = row.try_get("quantity")?;
        let kit_module_count: Option<i16> = row.try_get("kit_module_count")?;
        let modules = if matches!(category, Category::Memory) {
            kit_module_count.map(|count| i32::from(count) * i32::from(quantity))
        } else {
            None
        };

        let component = ComponentSummary {
            id: row.try_get("id")?,
            category,
            brand: row.try_get("brand")?,
            name: row.try_get("name")?,
            reference_price: row.try_get("reference_price")?,
            model_key: row.try_get("model_key")?,
            // El listado del catálogo es quien expone las especificaciones clave.
            key_specs: Vec::new(),
            completeness: None,
        };
        let line = ConfigurationComponent {
            category,
            component,
            quantity,
            modules,
        };
        entries.push((line, row.try_get::<Option<i32>, _>("consumption_w")?));
    }

    let (components, summary) = summarize(entries);

    Ok(Some(Configuration {
        public_id: public_id.to_owned(),
        components,
        summary,
    }))
}

fn summarize(
    mut entries: Vec<(ConfigurationComponent, Option<i32>)>,
) -> (Vec<ConfigurationComponent>, ConfigurationSummary) {
    entries.sort_by_key(|(line, _)| (category_order(line.category), line.component.id));
    let (components, consumption): (Vec<_>, Vec<_>) = entries.into_iter().unzip();
    let summary = ConfigurationSummary::build(&components, &consumption);
    (components, summary)
}
