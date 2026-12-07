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
    paths(crate::health::health, crate::catalog::list, crate::catalog::detail),
    components(schemas(
        crate::error::ErrorBody,
        crate::health::Health,
        crate::catalog::Category,
        crate::catalog::ComponentSummary,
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
        crate::catalog::StorageSpecs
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

    use super::{ApiDoc, OPENAPI_PATH};
    use utoipa::OpenApi;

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
    fn la_ruta_del_contrato_cuelga_de_la_documentacion() {
        assert!(OPENAPI_PATH.starts_with(super::UI_PATH));
    }
}
