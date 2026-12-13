//! Catálogo (spec 2.2): listado por categoría y detalle de piezas.
//!
//! El listado busca por texto, filtra por especificación y precio, ordena y
//! pagina con el total de resultados. El detalle devuelve todas las
//! especificaciones de la pieza, su `model_key` y los campos que faltan.
//! El orden por rendimiento espera al spec 1.6 y el filtro "solo compatibles"
//! espera al validador del spec 2.4.

mod model;
mod store;

pub use model::{
    CaseSpecs, CatalogQuery, Category, Completeness, ComponentDetail, ComponentPage,
    ComponentSpecs, ComponentSummary, CoolerSpecs, CpuSpecs, GpuSpecs, KeySpec, KeySpecValue,
    MemorySpecs, MotherboardSpecs, PowerConnector, PsuSpecs, StorageSpecs,
};

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    response::Response,
    routing::get,
};

use crate::{
    AppState,
    error::{self, ErrorBody},
};

/// Enrutador del catálogo.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/components", get(list))
        .route("/components/{id}", get(detail))
}

/// Lista las piezas del catálogo por categoría.
#[utoipa::path(
    get,
    path = "/components",
    tag = "catálogo",
    operation_id = "list_components",
    summary = "Lista las piezas del catálogo por categoría",
    description = "Busca por texto, filtra por socket, tipo de memoria, marca y rango \
                   de precio, ordena por nombre o precio y pagina con el total.",
    params(CatalogQuery),
    responses(
        (status = 200, description = "Página de piezas que cumplen los filtros", body = ComponentPage),
        (status = 400, description = "Parámetros de búsqueda no válidos", body = ErrorBody),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al consultar el catálogo", body = ErrorBody)
    )
)]
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<CatalogQuery>,
) -> Result<Json<ComponentPage>, Response> {
    let request = query
        .validate()
        .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;
    let (total, items) = store::page(state.db(), &request)
        .await
        .map_err(database_error)?;

    Ok(Json(ComponentPage {
        items,
        total,
        page: request.page,
        page_size: request.page_size,
    }))
}

/// Detalle de una pieza del catálogo.
#[utoipa::path(
    get,
    path = "/components/{id}",
    tag = "catálogo",
    operation_id = "get_component",
    summary = "Detalle de una pieza del catálogo",
    description = "Devuelve las especificaciones de la pieza, su modelo 3D y los \
                   campos que la fuente no trajo.",
    params(("id" = i64, Path, description = "Identificador de la pieza")),
    responses(
        (status = 200, description = "Detalle de la pieza", body = ComponentDetail),
        (status = 400, description = "Identificador no válido", body = ErrorBody),
        (status = 404, description = "La pieza no existe", body = ErrorBody),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al consultar el catálogo", body = ErrorBody)
    )
)]
pub async fn detail(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ComponentDetail>, Response> {
    let id = id.trim().parse::<i64>().map_err(|_| {
        error::response(
            ErrorBody::new(
                "invalid_id",
                "El identificador de la pieza debe ser un número entero.",
            ),
            StatusCode::BAD_REQUEST,
        )
    })?;

    match store::detail(state.db(), id).await {
        Ok(Some(detail)) => Ok(Json(detail)),
        Ok(None) => Err(error::response(
            ErrorBody::not_found(),
            StatusCode::NOT_FOUND,
        )),
        Err(failure) => Err(database_error(failure)),
    }
}

fn database_error(failure: store::StoreError) -> Response {
    tracing::error!(error = %failure, "falló una consulta del catálogo");
    error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
}

#[cfg(test)]
mod tests {
    use std::{
        error::Error,
        net::{IpAddr, Ipv4Addr, SocketAddr},
        time::Duration,
    };

    use axum::{
        Router,
        body::{Body, to_bytes},
        extract::ConnectInfo,
        http::{Request, StatusCode},
    };
    use sqlx::{PgPool, postgres::PgPoolOptions};
    use tower::ServiceExt;

    use crate::{Config, app_with};

    const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 41000);

    fn pool_sin_base() -> Result<PgPool, sqlx::Error> {
        PgPoolOptions::new()
            .max_connections(1)
            .acquire_timeout(Duration::from_secs(1))
            .connect_lazy("postgres://pc_builder:pc_builder@127.0.0.1:1/pc_builder_pruebas")
    }

    fn app() -> Result<Router, Box<dyn Error>> {
        Ok(app_with(pool_sin_base()?, Config::new(1, 100)?)?)
    }

    fn request(uri: &str) -> Result<Request<Body>, axum::http::Error> {
        let mut request = Request::builder().uri(uri).body(Body::empty())?;
        request.extensions_mut().insert(ConnectInfo(PEER));
        Ok(request)
    }

    async fn error_code(uri: &str) -> Result<String, Box<dyn Error>> {
        let response = app()?.oneshot(request(uri)?).await?;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "uri: {uri}");
        let bytes = to_bytes(response.into_body(), 4096).await?;
        let body: serde_json::Value = serde_json::from_slice(&bytes)?;
        Ok(body["code"].as_str().unwrap_or_default().to_owned())
    }

    #[tokio::test]
    async fn la_categoria_obligatoria_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
        assert_eq!(error_code("/components").await?, "missing_category");
        Ok(())
    }

    #[tokio::test]
    async fn la_categoria_invalida_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
        assert_eq!(
            error_code("/components?category=ram").await?,
            "invalid_category"
        );
        Ok(())
    }

    #[tokio::test]
    async fn un_filtro_fuera_de_categoria_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
        assert_eq!(
            error_code("/components?category=gpu&socket=am5").await?,
            "invalid_filter"
        );
        Ok(())
    }

    #[tokio::test]
    async fn el_orden_por_rendimiento_avisa_que_espera_al_spec_1_6() -> Result<(), Box<dyn Error>> {
        assert_eq!(
            error_code("/components?category=cpu&sort=performance").await?,
            "sort_not_available"
        );
        Ok(())
    }

    #[tokio::test]
    async fn el_filtro_de_compatibilidad_avisa_que_espera_al_spec_2_4() -> Result<(), Box<dyn Error>>
    {
        assert_eq!(
            error_code("/components?category=cpu&compatible=true").await?,
            "filter_not_available"
        );
        Ok(())
    }

    #[tokio::test]
    async fn un_identificador_no_numerico_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
        assert_eq!(error_code("/components/abc").await?, "invalid_id");
        Ok(())
    }
}
