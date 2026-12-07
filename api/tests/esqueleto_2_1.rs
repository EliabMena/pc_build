//! Pruebas del esqueleto de la API (spec 2.1).
//!
//! Verifican el contrato OpenAPI publicado, la documentación navegable, el
//! estado de la base de datos, los errores uniformes, el log por petición y el
//! límite de peticiones por origen. Las pruebas que consultan PostgreSQL se
//! omiten cuando no hay `TEST_DATABASE_URL` ni `DATABASE_URL`.

use std::{
    env,
    error::Error,
    io::Write,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{HeaderMap, Request, StatusCode, header},
};
use pc_builder_api::{RateLimit, app_with_rate_limit};
use serde_json::Value;
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

const ORIGIN: &str = "192.0.2.10";

fn unreachable_pool() -> TestResult<PgPool> {
    Ok(PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_millis(300))
        .connect_lazy("postgres://pc_builder:pc_builder@127.0.0.1:1/pc_builder")?)
}

fn test_app() -> TestResult<Router> {
    Ok(app_with_rate_limit(
        unreachable_pool()?,
        RateLimit::new(1_000, 1_000),
    ))
}

fn peer(ip: &str) -> TestResult<SocketAddr> {
    let ip = ip.parse()?;
    Ok(SocketAddr::new(ip, 40_000))
}

async fn send_from(
    app: &Router,
    method: &str,
    uri: &str,
    peer: SocketAddr,
) -> TestResult<(StatusCode, HeaderMap, Vec<u8>)> {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .extension(ConnectInfo(peer))
        .body(Body::empty())?;
    let response = app.clone().oneshot(request).await?;
    let status = response.status();
    let headers = response.headers().clone();
    let body = to_bytes(response.into_body(), 1024 * 1024).await?;

    Ok((status, headers, body.to_vec()))
}

async fn get_from(
    app: &Router,
    uri: &str,
    peer: SocketAddr,
) -> TestResult<(StatusCode, HeaderMap, Vec<u8>)> {
    send_from(app, "GET", uri, peer).await
}

async fn get(app: &Router, uri: &str) -> TestResult<(StatusCode, HeaderMap, Vec<u8>)> {
    get_from(app, uri, peer(ORIGIN)?).await
}

fn parse(body: &[u8]) -> TestResult<Value> {
    Ok(serde_json::from_slice(body)?)
}

fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("application/json"))
}

const DATABASE_VARS: [&str; 2] = ["TEST_DATABASE_URL", "DATABASE_URL"];

fn database_url() -> Option<String> {
    DATABASE_VARS
        .iter()
        .find_map(|name| env::var(name).ok().filter(|value| !value.trim().is_empty()))
}

#[tokio::test]
async fn el_contrato_openapi_se_publica_con_la_salud_y_los_errores() -> TestResult {
    let app = test_app()?;
    let (status, headers, body) = get(&app, "/openapi.json").await?;

    assert_eq!(status, StatusCode::OK);
    assert!(is_json(&headers), "el contrato debe ser JSON");

    let document = parse(&body)?;
    assert!(
        document["openapi"]
            .as_str()
            .is_some_and(|version| version.starts_with("3.")),
        "el contrato debe declarar OpenAPI 3"
    );
    assert_eq!(document["info"]["title"], "API de PC Builder");
    assert_eq!(
        document["paths"]["/health"]["get"]["responses"]["200"]["content"]["application/json"]["schema"]
            ["$ref"],
        "#/components/schemas/Health"
    );
    assert_eq!(
        document["paths"]["/health"]["get"]["responses"]["503"]["content"]["application/json"]["schema"]
            ["$ref"],
        "#/components/schemas/Health"
    );
    for campo in ["code", "message"] {
        assert_eq!(
            document["components"]["schemas"]["ErrorBody"]["properties"][campo]["type"], "string",
            "el error uniforme debe exponer {campo}"
        );
    }

    Ok(())
}

#[tokio::test]
async fn la_documentacion_es_navegable() -> TestResult {
    let app = test_app()?;

    let (status, headers, _) = get(&app, "/docs").await?;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(
        headers
            .get(header::LOCATION)
            .and_then(|value| value.to_str().ok()),
        Some("/docs/")
    );

    let (status, headers, body) = get(&app, "/docs/").await?;
    assert_eq!(status, StatusCode::OK);
    assert!(
        headers
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.starts_with("text/html"))
    );
    let html = String::from_utf8(body)?;
    assert!(
        html.to_lowercase().contains("swagger"),
        "la página debe ser Swagger UI"
    );

    let (status, _, _) = get(&app, "/docs/swagger-ui.css").await?;
    assert_eq!(status, StatusCode::OK, "la página debe cargar sus recursos");

    Ok(())
}

#[tokio::test]
async fn la_salud_refleja_una_base_no_disponible() -> TestResult {
    let app = test_app()?;
    let (status, headers, body) = get(&app, "/health").await?;

    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(is_json(&headers));
    let health = parse(&body)?;
    assert_eq!(health["status"], "degraded");
    assert_eq!(health["database"], "error");

    Ok(())
}

#[tokio::test]
async fn la_salud_confirma_una_base_disponible() -> TestResult {
    let Some(url) = database_url() else {
        eprintln!("sin TEST_DATABASE_URL ni DATABASE_URL: se omite la salud con base real");
        return Ok(());
    };

    let pool = PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_secs(3))
        .connect(&url)
        .await?;
    let app = app_with_rate_limit(pool, RateLimit::new(1_000, 1_000));

    let (status, headers, body) = get(&app, "/health").await?;

    assert_eq!(status, StatusCode::OK);
    assert!(is_json(&headers));
    let health = parse(&body)?;
    assert_eq!(health["status"], "ok");
    assert_eq!(health["database"], "ok");

    Ok(())
}

#[tokio::test]
async fn las_rutas_desconocidas_responden_con_el_error_uniforme() -> TestResult {
    let app = test_app()?;
    let (status, headers, body) = get(&app, "/ruta-inexistente").await?;

    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(is_json(&headers), "el 404 debe ser JSON");
    let error = parse(&body)?;
    assert_eq!(error["code"], "not_found");
    assert!(
        error["message"]
            .as_str()
            .is_some_and(|message| message.contains("No se encontró")),
        "el mensaje debe estar en español"
    );

    Ok(())
}

#[tokio::test]
async fn los_recursos_inexistentes_de_la_documentacion_usan_el_error_uniforme() -> TestResult {
    let app = test_app()?;
    let (status, headers, body) = get(&app, "/docs/noexiste").await?;

    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(
        is_json(&headers),
        "el 404 de la documentación debe ser JSON uniforme"
    );
    let error = parse(&body)?;
    assert_eq!(error["code"], "not_found");
    assert!(
        error["message"]
            .as_str()
            .is_some_and(|message| message.contains("No se encontró")),
        "el mensaje debe estar en español"
    );

    // Los recursos reales de Swagger UI siguen sirviéndose con normalidad.
    let (status, _, body) = get(&app, "/docs/swagger-ui.css").await?;
    assert_eq!(status, StatusCode::OK);
    assert!(
        !body.is_empty(),
        "el recurso de Swagger UI no debe vaciarse"
    );

    Ok(())
}

#[tokio::test]
async fn los_metodos_no_permitidos_responden_con_el_error_uniforme() -> TestResult {
    let app = test_app()?;
    let (status, headers, body) = send_from(&app, "POST", "/health", peer(ORIGIN)?).await?;

    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
    assert!(is_json(&headers), "el 405 debe ser JSON");
    let error = parse(&body)?;
    assert_eq!(error["code"], "method_not_allowed");
    assert!(
        error["message"]
            .as_str()
            .is_some_and(|message| message.contains("El método HTTP"))
    );

    Ok(())
}

#[tokio::test]
async fn el_contrato_y_la_documentacion_rechazan_otros_metodos_con_el_error_uniforme() -> TestResult
{
    let app = test_app()?;

    for uri in ["/openapi.json", "/docs", "/docs/", "/docs/swagger-ui.css"] {
        let (status, headers, body) = send_from(&app, "POST", uri, peer(ORIGIN)?).await?;

        assert_eq!(
            status,
            StatusCode::METHOD_NOT_ALLOWED,
            "POST {uri} debe responder 405"
        );
        assert!(is_json(&headers), "el 405 de {uri} debe ser JSON");
        let error = parse(&body)?;
        assert_eq!(
            error["code"], "method_not_allowed",
            "POST {uri} debe usar el código estable"
        );
        assert!(
            error["message"]
                .as_str()
                .is_some_and(|message| message.contains("El método HTTP")),
            "POST {uri} debe usar el mensaje uniforme en español"
        );
    }

    Ok(())
}

#[tokio::test]
async fn el_limite_de_peticiones_por_origen_responde_con_error_uniforme() -> TestResult {
    let app = app_with_rate_limit(unreachable_pool()?, RateLimit::new(1, 1));

    let (first, _, _) = get(&app, "/openapi.json").await?;
    assert_eq!(first, StatusCode::OK);

    let (second, headers, body) = get(&app, "/openapi.json").await?;
    assert_eq!(second, StatusCode::TOO_MANY_REQUESTS);
    let retry_after = headers
        .get("retry-after")
        .and_then(|value| value.to_str().ok())
        .ok_or("la respuesta debe indicar cuándo reintentar")?;
    assert!(
        retry_after.parse::<u64>().is_ok_and(|seconds| seconds >= 1),
        "retry-after debe ser un entero de al menos 1 segundo: {retry_after}"
    );
    assert_eq!(
        headers
            .get("x-ratelimit-after")
            .and_then(|value| value.to_str().ok()),
        Some(retry_after),
        "x-ratelimit-after no puede contradecir a retry-after"
    );
    let error = parse(&body)?;
    assert_eq!(error["code"], "too_many_requests");
    assert!(
        error["message"]
            .as_str()
            .is_some_and(|message| message.contains("Demasiadas solicitudes")),
        "el mensaje debe estar en español"
    );

    let (other_origin, _, _) = get_from(&app, "/openapi.json", peer("192.0.2.11")?).await?;
    assert_eq!(
        other_origin,
        StatusCode::OK,
        "el límite debe aplicarse por par: otro origen conserva su cuota"
    );

    Ok(())
}

#[tokio::test]
async fn las_cabeceras_de_reenvio_no_evaden_el_limite() -> TestResult {
    let app = app_with_rate_limit(unreachable_pool()?, RateLimit::new(1, 1));
    let origin = peer(ORIGIN)?;

    let request = Request::builder()
        .uri("/openapi.json")
        .header("x-forwarded-for", "203.0.113.7")
        .header("x-real-ip", "203.0.113.7")
        .header("forwarded", "for=203.0.113.7")
        .extension(ConnectInfo(origin))
        .body(Body::empty())?;
    let first = app.clone().oneshot(request).await?.status();
    assert_eq!(first, StatusCode::OK);

    let request = Request::builder()
        .uri("/openapi.json")
        .header("x-forwarded-for", "203.0.113.8")
        .header("x-real-ip", "203.0.113.8")
        .header("forwarded", "for=203.0.113.8")
        .extension(ConnectInfo(origin))
        .body(Body::empty())?;
    let second = app.clone().oneshot(request).await?.status();
    assert_eq!(
        second,
        StatusCode::TOO_MANY_REQUESTS,
        "falsear las cabeceras de reenvío no debe dar una cuota nueva"
    );

    Ok(())
}

#[tokio::test]
async fn la_tasa_se_aplica_en_peticiones_por_segundo() -> TestResult {
    let app = app_with_rate_limit(unreachable_pool()?, RateLimit::new(10, 1));
    let origin = peer(ORIGIN)?;

    let (first, _, _) = get_from(&app, "/openapi.json", origin).await?;
    assert_eq!(first, StatusCode::OK);

    let (second, _, _) = get_from(&app, "/openapi.json", origin).await?;
    assert_eq!(second, StatusCode::TOO_MANY_REQUESTS);

    // A 10 peticiones/s la cuota se repone cada 100 ms; con 200 ms debe haber
    // al menos una petición disponible. Si la tasa se interpretara como un
    // periodo de 10 s, esta petición seguiría limitada.
    tokio::time::sleep(Duration::from_millis(200)).await;
    let (third, _, _) = get_from(&app, "/openapi.json", origin).await?;
    assert_eq!(
        third,
        StatusCode::OK,
        "la tasa configurada debe reponerse en segundos, no en décadas"
    );

    Ok(())
}

#[derive(Clone, Default)]
struct LogBuffer(Arc<Mutex<Vec<u8>>>);

impl LogBuffer {
    fn text(&self) -> Result<String, std::io::Error> {
        let bytes = self
            .0
            .lock()
            .map_err(|_| std::io::Error::other("buffer de logs envenenado"))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

impl Write for LogBuffer {
    fn write(&mut self, input: &[u8]) -> std::io::Result<usize> {
        self.0
            .lock()
            .map_err(|_| std::io::Error::other("buffer de logs envenenado"))?
            .extend_from_slice(input);
        Ok(input.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for LogBuffer {
    type Writer = LogBuffer;

    fn make_writer(&'a self) -> Self::Writer {
        self.clone()
    }
}

/// Subscriber global del binario de pruebas. Es global porque el enrutador
/// puede atender la petición en otro hilo; así la captura no depende del hilo
/// de la prueba. El buffer es compartido y la prueba busca su ruta única.
fn global_logs() -> &'static LogBuffer {
    static LOGS: std::sync::OnceLock<LogBuffer> = std::sync::OnceLock::new();

    LOGS.get_or_init(|| {
        let buffer = LogBuffer::default();
        let subscriber = tracing_subscriber::fmt()
            .with_writer(buffer.clone())
            .with_ansi(false)
            .without_time()
            .finish();
        if tracing::subscriber::set_global_default(subscriber).is_err() {
            eprintln!("ya hay un subscriber global: la captura de logs puede faltar");
        }
        buffer
    })
}

#[tokio::test]
async fn el_log_incluye_ruta_tiempo_y_resultado_sin_datos_personales() -> TestResult {
    let logs_buffer = global_logs();

    let app = test_app()?;
    let (status, _, _) = get(
        &app,
        "/log-sin-datos-personales?correo=persona@example.test",
    )
    .await?;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let logs = logs_buffer.text()?;
    assert!(
        logs.contains("path=/log-sin-datos-personales"),
        "falta la ruta: {logs}"
    );
    assert!(logs.contains("method=GET"), "falta el método: {logs}");
    assert!(logs.contains("status=404"), "falta el resultado: {logs}");
    assert!(logs.contains("elapsed_ms="), "falta el tiempo: {logs}");
    assert!(
        !logs.contains("correo") && !logs.contains("example.test"),
        "el log no puede incluir la cadena de consulta: {logs}"
    );

    Ok(())
}
