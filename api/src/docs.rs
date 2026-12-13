//! Contrato OpenAPI y documentación navegable (spec 2.1).
//!
//! El contrato se genera desde el servicio y se publica en
//! `/api-docs/openapi.json`; Swagger UI lo muestra en `/api-docs`.
//! El frontend genera su cliente tipado a partir de ese JSON.

use axum::Router;
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

/// Ruta de la página de documentación navegable.
pub const UI_PATH: &str = "/api-docs";
/// Ruta del contrato OpenAPI en JSON.
pub const OPENAPI_PATH: &str = "/api-docs/openapi.json";

/// Contrato OpenAPI de la API.
#[derive(OpenApi)]
#[openapi(
    info(
        title = "API de PC Builder",
        version = env!("CARGO_PKG_VERSION"),
        description = "Catálogo, configuraciones y compatibilidad. \
                       Los errores usan un cuerpo uniforme con código y mensaje en español."
    ),
    paths(
        crate::health::health,
        crate::catalog::list,
        crate::catalog::detail,
        crate::configurations::create,
        crate::configurations::preview,
        crate::configurations::detail,
        crate::configurations::duplicate,
        crate::compatibility::check,
        crate::compatibility::check_saved,
        crate::fps::simulate,
        crate::fps::list_games,
        crate::value::compare,
        crate::reports::dashboard,
        crate::reports::configuration_report
    ),
    components(schemas(
        crate::error::ErrorBody,
        crate::health::Health,
        crate::catalog::Category,
        crate::catalog::ComponentSummary,
        crate::catalog::KeySpec,
        crate::catalog::KeySpecValue,
        crate::catalog::ComponentPage,
        crate::catalog::ComponentDetail,
        crate::catalog::ComponentSpecs,
        crate::catalog::PowerConnector,
        crate::catalog::CpuSpecs,
        crate::catalog::MotherboardSpecs,
        crate::catalog::MemorySpecs,
        crate::catalog::GpuSpecs,
        crate::catalog::CaseSpecs,
        crate::catalog::PsuSpecs,
        crate::catalog::CoolerSpecs,
        crate::catalog::StorageSpecs,
        crate::configurations::CreateConfiguration,
        crate::configurations::ComponentLineInput,
        crate::configurations::Configuration,
        crate::configurations::ConfigurationPreview,
        crate::configurations::ConfigurationComponent,
        crate::configurations::ConfigurationSummary,
        crate::configurations::MissingComponent,
        crate::compatibility::CompatibilityRequest,
        crate::compatibility::CompatibilityReport,
        crate::compatibility::CompatibilityResult,
        crate::compatibility::CompatibilityMeasurements,
        crate::compatibility::ComponentRef,
        crate::compatibility::Severity,
        crate::compatibility::OverallStatus,
        crate::compatibility::PowerConsumption,
        crate::compatibility::ConsumptionPart,
        crate::compatibility::MissingConsumption,
        crate::compatibility::ConsumptionStatus,
        crate::fps::SimulationRequest,
        crate::fps::GameList,
        crate::fps::SimulationReport,
        crate::fps::GameEstimate,
        crate::fps::FpsRange,
        crate::fps::SimulationStatus,
        crate::fps::EstimateOrigin,
        crate::fps::Confidence,
        crate::fps::Classification,
        crate::fps::BottleneckLabel,
        crate::value::ValueRequest,
        crate::value::ValueConfigurationInput,
        crate::value::ValueComparisonReport,
        crate::value::ValueReport,
        crate::value::PriceStatus,
        crate::value::MissingPrice,
        crate::value::PerformancePart,
        crate::value::MissingPerformance,
        crate::value::GameValue,
        crate::value::ComponentValue,
        crate::value::Suggestion,
        crate::reports::DashboardReport,
        crate::reports::SelectedComponent,
        crate::reports::CompatibilityErrorCount,
        crate::reports::BudgetRangeCount,
        crate::reports::GameQueryCount,
        crate::reports::DataCoverage,
        crate::reports::ReportRequest,
        crate::reports::ConfigurationReport
    )),
    modifiers(&SinLicencia)
)]
pub struct ApiDoc;

/// Quita la licencia vacía que utoipa toma de `Cargo.toml` cuando el paquete
/// no declara una; un objeto `license` sin nombre no es válido en OpenAPI.
struct SinLicencia;

impl utoipa::Modify for SinLicencia {
    fn modify(&self, document: &mut utoipa::openapi::OpenApi) {
        document.info.license = None;
    }
}

/// Enrutador de Swagger UI y del contrato JSON.
pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
{
    Router::<S>::from(SwaggerUi::new(UI_PATH).url(OPENAPI_PATH, ApiDoc::openapi()))
}

#[cfg(test)]
mod tests {
    use std::error::Error;

    use serde_json::Value;
    use utoipa::OpenApi;

    use super::{ApiDoc, OPENAPI_PATH};
    use crate::catalog::{
        CaseSpecs, Category, ComponentDetail, ComponentSpecs, CoolerSpecs, CpuSpecs, GpuSpecs,
        MemorySpecs, MotherboardSpecs, PsuSpecs, StorageSpecs,
    };

    /// Piezas de ejemplo, una por categoría, para validar el detalle contra el
    /// contrato generado.
    fn muestras() -> Vec<(Category, ComponentSpecs)> {
        vec![
            (
                Category::Cpu,
                ComponentSpecs::Cpu(CpuSpecs {
                    socket: Some("am5".to_owned()),
                    tdp_w: Some(120),
                    integrated_graphics: None,
                }),
            ),
            (
                Category::Motherboard,
                ComponentSpecs::Motherboard(MotherboardSpecs {
                    socket: Some("am5".to_owned()),
                    memory_type: Some("ddr5".to_owned()),
                    form_factor: Some("atx".to_owned()),
                    memory_slots: Some(4),
                    max_memory_gb: Some(128),
                    m2_slots: Some(2),
                    sata_ports: None,
                }),
            ),
            (
                Category::Memory,
                ComponentSpecs::Memory(MemorySpecs {
                    memory_type: Some("ddr5".to_owned()),
                    module_count: Some(2),
                    capacity_gb: Some(32),
                    speed_mhz: Some(6000),
                    lighting: Some(true),
                }),
            ),
            (
                Category::Gpu,
                ComponentSpecs::Gpu(GpuSpecs {
                    chip_manufacturer: Some("nvidia".to_owned()),
                    length_mm: Some(300),
                    power_consumption_w: None,
                }),
            ),
            (
                Category::Case,
                ComponentSpecs::Case(CaseSpecs {
                    supported_motherboard_form_factors: Some(vec!["atx".to_owned()]),
                    max_gpu_length_mm: Some(400),
                    max_cooler_height_mm: None,
                    supported_radiators_mm: Some(vec![240, 360]),
                }),
            ),
            (
                Category::Psu,
                ComponentSpecs::Psu(PsuSpecs {
                    wattage_w: Some(750),
                    efficiency_certification: Some("gold".to_owned()),
                }),
            ),
            (
                Category::Cooler,
                ComponentSpecs::Cooler(CoolerSpecs {
                    cooler_type: Some("air".to_owned()),
                    air_height_mm: Some(165),
                    radiator_size_mm: None,
                    supported_sockets: Some(vec!["am5".to_owned(), "lga1700".to_owned()]),
                }),
            ),
            (
                Category::Storage,
                ComponentSpecs::Storage(StorageSpecs {
                    interface: Some("nvme".to_owned()),
                    form_factor: Some("m2".to_owned()),
                }),
            ),
        ]
    }

    /// Resuelve un `$ref` local del contrato.
    fn resolver<'a>(schema: &'a Value, root: &'a Value) -> &'a Value {
        match schema.get("$ref").and_then(Value::as_str) {
            Some(reference) => {
                let name = reference.rsplit('/').next().unwrap_or_default();
                &root["components"]["schemas"][name]
            }
            None => schema,
        }
    }

    fn coincide_tipo(tipo: &str, valor: &Value) -> bool {
        match tipo {
            "null" => valor.is_null(),
            "string" => valor.is_string(),
            "integer" => valor.is_i64() || valor.is_u64(),
            "number" => valor.is_number(),
            "boolean" => valor.is_boolean(),
            "array" => valor.is_array(),
            "object" => valor.is_object(),
            _ => true,
        }
    }

    fn coincide_tipos(tipos: &Value, valor: &Value) -> bool {
        match tipos {
            Value::String(tipo) => coincide_tipo(tipo, valor),
            Value::Array(lista) => lista
                .iter()
                .any(|tipo| tipo.as_str().is_some_and(|tipo| coincide_tipo(tipo, valor))),
            _ => true,
        }
    }

    /// Valida un valor contra el subconjunto del contrato que usa el catálogo:
    /// `$ref`, `oneOf`, `type`, `required`, `properties` e `items`.
    fn valida(schema: &Value, valor: &Value, root: &Value) -> bool {
        let schema = resolver(schema, root);

        if let Some(ramas) = schema.get("oneOf").and_then(Value::as_array)
            && ramas
                .iter()
                .filter(|rama| valida(rama, valor, root))
                .count()
                != 1
        {
            return false;
        }

        if let Some(tipos) = schema.get("type")
            && !coincide_tipos(tipos, valor)
        {
            return false;
        }

        if let Some(objeto) = valor.as_object() {
            if let Some(requeridos) = schema.get("required").and_then(Value::as_array)
                && requeridos
                    .iter()
                    .filter_map(Value::as_str)
                    .any(|nombre| !objeto.contains_key(nombre))
            {
                return false;
            }
            if let Some(propiedades) = schema.get("properties").and_then(Value::as_object) {
                for (nombre, subesquema) in propiedades {
                    if let Some(campo) = objeto.get(nombre)
                        && !valida(subesquema, campo, root)
                    {
                        return false;
                    }
                }
            }
        }

        if let Some(elementos) = schema.get("items")
            && let Some(lista) = valor.as_array()
        {
            return lista
                .iter()
                .all(|elemento| valida(elementos, elemento, root));
        }

        true
    }

    #[test]
    fn el_detalle_de_cada_categoria_valida_contra_el_contrato() -> Result<(), Box<dyn Error>> {
        let document = serde_json::to_value(ApiDoc::openapi())?;
        let detail = &document["components"]["schemas"]["ComponentDetail"];
        let ramas = document["components"]["schemas"]["ComponentSpecs"]["oneOf"]
            .as_array()
            .ok_or_else(|| "ComponentSpecs debe ser un oneOf".to_owned())?
            .clone();

        for (category, specs) in muestras() {
            let pieza = ComponentDetail {
                id: 1,
                category,
                brand: "Marca".to_owned(),
                name: "Pieza".to_owned(),
                reference_price: Some(99.0),
                model_key: Some("modelo".to_owned()),
                specs,
                power_connectors: Vec::new(),
                missing_fields: Vec::new(),
                completeness: crate::catalog::Completeness {
                    present: 0,
                    total: 0,
                },
            };
            let respuesta = serde_json::to_value(&pieza)?;

            assert!(
                valida(detail, &respuesta, &document),
                "el detalle de {category:?} no valida contra ComponentDetail"
            );

            let coincidencias = ramas
                .iter()
                .filter(|rama| valida(rama, &respuesta["specs"], &document))
                .count();
            assert_eq!(
                coincidencias, 1,
                "las especificaciones de {category:?} deben coincidir con una sola rama del oneOf"
            );
        }

        Ok(())
    }

    #[test]
    fn el_contrato_declara_health_y_el_error_uniforme() -> Result<(), Box<dyn Error>> {
        let document = ApiDoc::openapi().to_pretty_json()?;
        let parsed: serde_json::Value = serde_json::from_str(&document)?;

        assert_eq!(parsed["openapi"], "3.1.0");
        assert_eq!(parsed["info"]["title"], "API de PC Builder");
        assert!(
            parsed["paths"]["/health"]["get"].is_object(),
            "el contrato debe documentar GET /health"
        );
        assert!(
            parsed["components"]["schemas"]["Health"].is_object(),
            "el contrato debe incluir el esquema de salud"
        );
        assert!(
            parsed["components"]["schemas"]["ErrorBody"].is_object(),
            "el contrato debe incluir el esquema de error uniforme"
        );
        let rate_limited = &parsed["paths"]["/health"]["get"]["responses"]["429"];
        assert!(
            rate_limited.is_object(),
            "el contrato debe documentar el rechazo 429 del limitador"
        );
        assert_eq!(
            rate_limited["content"]["application/json"]["schema"]["$ref"],
            "#/components/schemas/ErrorBody"
        );
        assert!(
            rate_limited["headers"]["Retry-After"].is_object(),
            "el contrato debe documentar la cabecera Retry-After"
        );
        Ok(())
    }

    #[test]
    fn el_contrato_documenta_el_validador_de_compatibilidad() -> Result<(), Box<dyn Error>> {
        let document = serde_json::to_value(ApiDoc::openapi())?;

        assert!(
            document["paths"]["/compatibility"]["post"].is_object(),
            "el contrato debe documentar POST /compatibility"
        );
        assert!(
            document["paths"]["/configurations/{public_id}/compatibility"]["get"].is_object(),
            "el contrato debe documentar la validación de una configuración guardada"
        );
        for schema in [
            "CompatibilityRequest",
            "CompatibilityReport",
            "CompatibilityResult",
            "CompatibilityMeasurements",
            "ComponentRef",
            "Severity",
            "OverallStatus",
            "PowerConsumption",
            "ConsumptionPart",
            "MissingConsumption",
            "ConsumptionStatus",
        ] {
            assert!(
                document["components"]["schemas"][schema].is_object(),
                "el contrato debe incluir el esquema {schema}"
            );
        }
        Ok(())
    }

    #[test]
    fn el_contrato_documenta_el_costo_beneficio() -> Result<(), Box<dyn Error>> {
        let document = serde_json::to_value(ApiDoc::openapi())?;

        assert!(
            document["paths"]["/value/comparisons"]["post"].is_object(),
            "el contrato debe documentar POST /value/comparisons"
        );
        for schema in [
            "ValueRequest",
            "ValueConfigurationInput",
            "ValueComparisonReport",
            "ValueReport",
            "PriceStatus",
            "MissingPrice",
            "PerformancePart",
            "MissingPerformance",
            "GameValue",
            "ComponentValue",
            "Suggestion",
        ] {
            assert!(
                document["components"]["schemas"][schema].is_object(),
                "el contrato debe incluir el esquema {schema}"
            );
        }
        Ok(())
    }

    #[test]
    fn el_contrato_documenta_la_vista_previa_sin_persistencia() -> Result<(), Box<dyn Error>> {
        let document = serde_json::to_value(ApiDoc::openapi())?;

        assert!(
            document["paths"]["/configurations/preview"]["post"].is_object(),
            "el contrato debe documentar POST /configurations/preview"
        );
        assert!(
            document["components"]["schemas"]["ConfigurationPreview"].is_object(),
            "el contrato debe incluir ConfigurationPreview"
        );
        Ok(())
    }

    #[test]
    fn contrato_lista_juegos_tipados_y_errores_uniformes() -> Result<(), Box<dyn Error>> {
        let document = serde_json::to_value(ApiDoc::openapi())?;
        let endpoint = &document["paths"]["/fps/games"]["get"];
        assert_eq!(endpoint["operationId"], "list_fps_games");
        assert_eq!(
            endpoint["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
            "#/components/schemas/GameList"
        );
        assert_eq!(
            document["components"]["schemas"]["GameList"]["properties"]["games"]["items"]["type"],
            "string"
        );
        for status in ["429", "500"] {
            assert_eq!(
                endpoint["responses"][status]["content"]["application/json"]["schema"]["$ref"],
                "#/components/schemas/ErrorBody"
            );
        }
        Ok(())
    }

    #[test]
    fn el_contrato_documenta_el_dashboard_y_los_reportes() -> Result<(), Box<dyn Error>> {
        let document = serde_json::to_value(ApiDoc::openapi())?;

        assert!(
            document["paths"]["/dashboard"]["get"].is_object(),
            "el contrato debe documentar GET /dashboard"
        );
        assert!(
            document["paths"]["/reports/configurations"]["post"].is_object(),
            "el contrato debe documentar POST /reports/configurations"
        );
        for schema in [
            "DashboardReport",
            "SelectedComponent",
            "CompatibilityErrorCount",
            "BudgetRangeCount",
            "GameQueryCount",
            "DataCoverage",
            "ReportRequest",
            "ConfigurationReport",
        ] {
            assert!(
                document["components"]["schemas"][schema].is_object(),
                "el contrato debe incluir el esquema {schema}"
            );
        }
        Ok(())
    }

    #[test]
    fn la_ruta_del_contrato_cuelga_de_la_documentacion() {
        assert!(OPENAPI_PATH.starts_with(super::UI_PATH));
    }
}
