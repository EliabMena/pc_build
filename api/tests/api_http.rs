//! Pruebas HTTP del esqueleto de la API (spec 2.1).
//!
//! No requieren PostgreSQL salvo `health_con_base_responder_200`, que solo
//! corre si existe `TEST_DATABASE_URL` (nunca usa `DATABASE_URL`, para no
//! tocar la base de desarrollo).

use std::{
    error::Error,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    time::Duration,
};

use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Method, Request, StatusCode, header},
};
use pc_builder_api::{Config, app_with};
use serde_json::Value;
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

const PEER_A: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 40001);
const PEER_B: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 2)), 40002);

fn pool_sin_base() -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_secs(1))
        .connect_lazy("postgres://pc_builder:pc_builder@127.0.0.1:1/pc_builder_pruebas")
}

fn router(config: Config) -> Result<Router, Box<dyn Error>> {
    Ok(app_with(pool_sin_base()?, config)?)
}

fn request(
    method: Method,
    uri: &str,
    peer: SocketAddr,
) -> Result<Request<Body>, axum::http::Error> {
    let mut request = Request::builder()
        .method(method)
        .uri(uri)
        .body(Body::empty())?;
    request.extensions_mut().insert(ConnectInfo(peer));
    Ok(request)
}

async fn json(response: axum::response::Response) -> Result<Value, Box<dyn Error>> {
    let bytes = to_bytes(response.into_body(), 1 << 20).await?;
    Ok(serde_json::from_slice(&bytes)?)
}

#[tokio::test]
async fn health_sin_base_responde_503_con_estado() -> Result<(), Box<dyn Error>> {
    let response = router(Config::default())?
        .oneshot(request(Method::GET, "/health", PEER_A)?)
        .await?;

    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let body = json(response).await?;
    assert_eq!(body["status"], "degraded");
    assert_eq!(body["database"], "error");
    Ok(())
}

#[tokio::test]
async fn health_con_base_responder_200() -> Result<(), Box<dyn Error>> {
    let Ok(test_database_url) = std::env::var("TEST_DATABASE_URL") else {
        eprintln!("sin TEST_DATABASE_URL: se omite la prueba real de /health");
        return Ok(());
    };

    let db = PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_secs(3))
        .connect(&test_database_url)
        .await?;
    let response = app_with(db, Config::default())?
        .oneshot(request(Method::GET, "/health", PEER_A)?)
        .await?;

    assert_eq!(response.status(), StatusCode::OK);
    let body = json(response).await?;
    assert_eq!(body["status"], "ok");
    assert_eq!(body["database"], "ok");
    Ok(())
}

#[tokio::test]
async fn ruta_desconocida_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
    let response = router(Config::default())?
        .oneshot(request(Method::GET, "/no-existe", PEER_A)?)
        .await?;

    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        response.headers().get(header::CONTENT_TYPE),
        Some(&header::HeaderValue::from_static("application/json"))
    );
    let body = json(response).await?;
    assert_eq!(body["code"], "not_found");
    assert!(
        body["message"]
            .as_str()
            .is_some_and(|message| message.contains("recurso")),
        "el mensaje debe estar en español: {body}"
    );
    Ok(())
}

#[tokio::test]
async fn metodo_no_permitido_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
    let response = router(Config::default())?
        .oneshot(request(Method::POST, "/health", PEER_A)?)
        .await?;

    assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(
        response.headers().get(header::ALLOW),
        Some(&header::HeaderValue::from_static("GET,HEAD")),
        "el 405 debe indicar los métodos permitidos"
    );
    let body = json(response).await?;
    assert_eq!(body["code"], "method_not_allowed");
    assert!(
        body["message"]
            .as_str()
            .is_some_and(|message| message.contains("método") || message.contains("Método")),
        "el mensaje debe estar en español: {body}"
    );
    Ok(())
}

#[tokio::test]
async fn el_limite_es_por_origen_y_responde_error_uniforme() -> Result<(), Box<dyn Error>> {
    let config = Config::new(60, 1)?;
    let app = router(config)?;

    let primera = app
        .clone()
        .oneshot(request(Method::GET, "/health", PEER_A)?)
        .await?;
    assert_eq!(primera.status(), StatusCode::SERVICE_UNAVAILABLE);

    let segunda = app
        .clone()
        .oneshot(request(Method::GET, "/health", PEER_A)?)
        .await?;
    assert_eq!(segunda.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(
        segunda.headers().contains_key(header::RETRY_AFTER),
        "el rechazo debe indicar cuándo reintentar"
    );
    let body = json(segunda).await?;
    assert_eq!(body["code"], "rate_limited");
    assert!(
        body["message"]
            .as_str()
            .is_some_and(|message| message.contains("Demasiadas")),
        "el mensaje debe estar en español: {body}"
    );

    let otro_origen = app
        .oneshot(request(Method::GET, "/health", PEER_B)?)
        .await?;
    assert_eq!(
        otro_origen.status(),
        StatusCode::SERVICE_UNAVAILABLE,
        "el límite de un origen no puede afectar a otro"
    );
    Ok(())
}

#[tokio::test]
async fn los_recursos_desconocidos_de_la_documentacion_usan_error_uniforme()
-> Result<(), Box<dyn Error>> {
    let app = router(Config::default())?;

    let response = app
        .clone()
        .oneshot(request(Method::GET, "/api-docs/no-existe.js", PEER_A)?)
        .await?;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        response.headers().get(header::CONTENT_TYPE),
        Some(&header::HeaderValue::from_static("application/json"))
    );
    let body = json(response).await?;
    assert_eq!(body["code"], "not_found");
    assert!(
        body["message"]
            .as_str()
            .is_some_and(|message| message.contains("recurso")),
        "el mensaje debe estar en español: {body}"
    );

    let response = app
        .oneshot(request(Method::POST, "/api-docs/openapi.json", PEER_A)?)
        .await?;
    assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(
        response.headers().get(header::ALLOW),
        Some(&header::HeaderValue::from_static("GET,HEAD")),
        "el 405 de la documentación debe indicar los métodos permitidos"
    );
    let body = json(response).await?;
    assert_eq!(body["code"], "method_not_allowed");
    Ok(())
}

#[tokio::test]
async fn el_contrato_se_publica() -> Result<(), Box<dyn Error>> {
    let app = router(Config::default())?;

    let response = app
        .clone()
        .oneshot(request(Method::GET, "/api-docs/openapi.json", PEER_A)?)
        .await?;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response.headers().get(header::CONTENT_TYPE),
        Some(&header::HeaderValue::from_static("application/json"))
    );
    let body = json(response).await?;
    assert!(
        body["paths"]["/health"]["get"].is_object(),
        "el contrato publicado debe documentar GET /health"
    );
    assert!(
        body["components"]["schemas"]["ErrorBody"].is_object(),
        "el contrato debe describir el error uniforme"
    );
    assert!(
        body["paths"]["/health"]["get"]["responses"]["429"].is_object(),
        "el contrato publicado debe documentar el 429 del limitador"
    );
    assert!(
        body["paths"]["/health"]["get"]["responses"]["429"]["headers"]["Retry-After"].is_object(),
        "el 429 debe documentar cuándo reintentar"
    );

    let docs = app
        .oneshot(request(Method::GET, "/api-docs/", PEER_A)?)
        .await?;
    assert_eq!(docs.status(), StatusCode::OK);
    assert!(
        docs.headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.starts_with("text/html")),
        "la documentación debe ser una página HTML"
    );
    let html = String::from_utf8(to_bytes(docs.into_body(), 1 << 20).await?.to_vec())?;
    assert!(
        html.to_lowercase().contains("swagger"),
        "la página debe ser navegable con Swagger UI"
    );
    Ok(())
}
