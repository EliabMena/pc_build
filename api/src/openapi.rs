//! Contrato OpenAPI publicado por el servicio (spec 2.1).
//!
//! El documento se genera desde los manejadores y tipos de la API. Se publica
//! en `/openapi.json` y se puede explorar en `/docs`.

use utoipa::OpenApi;

use crate::{__path_health, Health, error::ErrorBody};

/// Documento OpenAPI de la API de PC Builder.
#[derive(OpenApi)]
#[openapi(
    info(
        title = "API de PC Builder",
        description = "Catálogo de componentes, configuraciones, compatibilidad y estimaciones."
    ),
    paths(health),
    components(schemas(Health, ErrorBody)),
    tags((name = "salud", description = "Estado del servicio y de la base de datos"))
)]
pub struct ApiDoc;

#[cfg(test)]
mod tests {
    use super::ApiDoc;
    use utoipa::OpenApi;

    #[test]
    fn el_contrato_publica_la_salud_y_los_errores() {
        let document = ApiDoc::openapi();
        let json = document
            .to_json()
            .ok()
            .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok());

        let Some(json) = json else {
            panic!("el contrato debe serializarse a JSON");
        };

        assert_eq!(json["info"]["title"], "API de PC Builder");
        assert!(json["paths"]["/health"]["get"].is_object());
        assert_eq!(
            json["paths"]["/health"]["get"]["responses"]["200"]["content"]["application/json"]["schema"]
                ["$ref"],
            "#/components/schemas/Health"
        );
        assert_eq!(
            json["components"]["schemas"]["ErrorBody"]["properties"]["code"]["type"],
            "string"
        );
        assert_eq!(
            json["components"]["schemas"]["ErrorBody"]["properties"]["message"]["type"],
            "string"
        );
    }
}
