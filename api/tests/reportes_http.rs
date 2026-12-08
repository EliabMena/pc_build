//! Pruebas HTTP del dashboard y del reporte por configuración (spec 2.9) con
//! PostgreSQL real.
//!
//! Cada prueba crea un esquema temporal dentro de la base indicada por
//! `TEST_DATABASE_URL`. Nunca se usa `DATABASE_URL`: la base de desarrollo no
//! se toca. Sin `TEST_DATABASE_URL` las pruebas se omiten, salvo en CI o con
//! `REQUIRE_TEST_DATABASE`, donde la falta de base falla.

use std::{
    error::Error,
    io,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Method, Request, StatusCode, header},
};
use pc_builder_api::{Config, MIGRATOR, app_with, app_with_model, fps::FpsModel};
use serde_json::{Value, json};
use sqlx::{Connection, PgConnection, PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 46000);

static NEXT_SCHEMA: AtomicU64 = AtomicU64::new(0);

struct TestDb {
    pool: PgPool,
    admin: PgConnection,
    schema: String,
}

impl TestDb {
    async fn open() -> Result<Option<Self>, Box<dyn Error>> {
        let Some(url) = test_database_url() else {
            return Ok(None);
        };

        let mut admin = PgConnection::connect(&url).await?;
        let schema = format!(
            "reportes_29_{}_{}",
            std::process::id(),
            NEXT_SCHEMA.fetch_add(1, Ordering::SeqCst)
        );
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA \"{schema}\"")))
            .execute(&mut admin)
            .await?;

        let pool = pool_in_schema(&url, &schema).await?;
        MIGRATOR.run(&pool).await?;

        Ok(Some(Self {
            pool,
            admin,
            schema,
        }))
    }

    async fn close(mut self) -> Result<(), Box<dyn Error>> {
        self.pool.close().await;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA \"{}\" CASCADE",
            self.schema
        )))
        .execute(&mut self.admin)
        .await?;
        self.admin.close().await?;
        Ok(())
    }
}

async fn pool_in_schema(url: &str, schema: &str) -> Result<PgPool, sqlx::Error> {
    let schema = schema.to_owned();
    PgPoolOptions::new()
        .max_connections(4)
        .acquire_timeout(Duration::from_secs(5))
        .after_connect(move |connection, _metadata| {
            let schema = schema.clone();
            Box::pin(async move {
                sqlx::query(sqlx::AssertSqlSafe(format!(
                    "SET search_path TO \"{schema}\""
                )))
                .execute(connection)
                .await?;
                Ok(())
            })
        })
        .connect(url)
        .await
}

fn test_database_url() -> Option<String> {
    fn enabled(name: &str) -> bool {
        std::env::var(name).is_ok_and(|value| {
            let value = value.trim();
            !value.is_empty() && !value.eq_ignore_ascii_case("false")
        })
    }

    let required = enabled("CI") || enabled("REQUIRE_TEST_DATABASE");

    match std::env::var("TEST_DATABASE_URL") {
        Ok(url) if !url.trim().is_empty() => Some(url),
        _ if required => panic!(
            "falta TEST_DATABASE_URL: las pruebas del dashboard y los reportes no se omiten en CI"
        ),
        _ => {
            eprintln!("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de reportes");
            None
        }
    }
}

fn model() -> Result<Arc<FpsModel>, Box<dyn Error>> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../datos/modelo_fps.json");
    let json = std::fs::read_to_string(path)?;
    Ok(Arc::new(pc_builder_api::fps::parse(&json)?))
}

fn router(pool: PgPool, model: Option<Arc<FpsModel>>) -> Result<Router, Box<dyn Error>> {
    let config = Config::new(1, 10_000)?;
    match model {
        Some(model) => Ok(app_with_model(pool, config, Some(model))?),
        None => Ok(app_with(pool, config)?),
    }
}

/// Escritor en memoria para inspeccionar los logs de una prueba.
#[derive(Clone)]
struct LogBuffer(Arc<Mutex<Vec<u8>>>);

impl io::Write for LogBuffer {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        if let Ok(mut logs) = self.0.lock() {
            logs.extend_from_slice(buffer);
        }
        Ok(buffer.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// Captura los logs del hilo actual durante la prueba.
fn capture_logs() -> (Arc<Mutex<Vec<u8>>>, tracing::subscriber::DefaultGuard) {
    let logs = Arc::new(Mutex::new(Vec::new()));
    let writer = logs.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_ansi(false)
        .with_max_level(tracing::Level::DEBUG)
        .with_writer(move || LogBuffer(writer.clone()))
        .finish();
    (logs, tracing::subscriber::set_default(subscriber))
}

fn json_request(
    method: Method,
    uri: &str,
    body: &Value,
) -> Result<Request<Body>, axum::http::Error> {
    let mut request = Request::builder()
        .method(method)
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))?;
    request.extensions_mut().insert(ConnectInfo(PEER));
    Ok(request)
}

fn request(method: Method, uri: &str) -> Result<Request<Body>, axum::http::Error> {
    let mut request = Request::builder()
        .method(method)
        .uri(uri)
        .body(Body::empty())?;
    request.extensions_mut().insert(ConnectInfo(PEER));
    Ok(request)
}

async fn send(app: &Router, request: Request<Body>) -> Result<(StatusCode, Value), Box<dyn Error>> {
    let response = app.clone().oneshot(request).await?;
    let status = response.status();
    let body = to_bytes(response.into_body(), 1_048_576).await?;
    let parsed = if body.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&body)?
    };
    Ok((status, parsed))
}

async fn post(
    app: &Router,
    uri: &str,
    body: &Value,
) -> Result<(StatusCode, Value), Box<dyn Error>> {
    send(app, json_request(Method::POST, uri, body)?).await
}

async fn get(app: &Router, uri: &str) -> Result<(StatusCode, Value), Box<dyn Error>> {
    send(app, request(Method::GET, uri)?).await
}

async fn insert_component(
    pool: &PgPool,
    source: i64,
    category: &str,
    brand: &str,
    name: &str,
    price: Option<f64>,
    record: &str,
) -> Result<i64, Box<dyn Error>> {
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO components \
         (category, brand, name, reference_price, source_id, source_record_id) \
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(category)
    .bind(brand)
    .bind(name)
    .bind(price)
    .bind(source)
    .bind(record)
    .fetch_one(pool)
    .await?;
    Ok(id)
}

struct Seed {
    cpu: i64,
    gpu: i64,
    case: i64,
}

async fn seed(pool: &PgPool) -> Result<Seed, Box<dyn Error>> {
    let source = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (code, name, source_url, license) \
         VALUES ('pruebas', 'Pruebas', 'https://example.test', 'CC0') RETURNING id",
    )
    .fetch_one(pool)
    .await?;

    // El dashboard solo publica juegos del catálogo (spec 2.9).
    sqlx::query("INSERT INTO games (name, source_id) VALUES ('Apex Legends', $1)")
        .bind(source)
        .execute(pool)
        .await?;

    let cpu = insert_component(
        pool,
        source,
        "cpu",
        "AMD",
        "Ryzen 7 9800X3D",
        Some(400.0),
        "cpu-reportes-1",
    )
    .await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'am5', 120, 'false')",
    )
    .bind(cpu)
    .execute(pool)
    .await?;

    let gpu = insert_component(
        pool,
        source,
        "gpu",
        "ASUS",
        "GeForce RTX 4070",
        Some(800.0),
        "gpu-reportes-1",
    )
    .await?;
    sqlx::query(
        "INSERT INTO gpu_specs (component_id, chip_manufacturer, length_mm, power_consumption_w) \
         VALUES ($1, 'nvidia', 300, 200)",
    )
    .bind(gpu)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO component_power_connectors (component_id, connector_type, quantity) \
         VALUES ($1, '8_pin_pcie', 1)",
    )
    .bind(gpu)
    .execute(pool)
    .await?;

    let case = insert_component(
        pool,
        source,
        "case",
        "Lian Li",
        "Lancool 216",
        None,
        "case-reportes-1",
    )
    .await?;
    sqlx::query(
        "INSERT INTO case_specs \
         (component_id, supported_motherboard_form_factors, max_gpu_length_mm, \
          max_cooler_height_mm, supported_radiators_mm) \
         VALUES ($1, ARRAY['atx']::text[], 250, 165, ARRAY[240]::integer[])",
    )
    .bind(case)
    .execute(pool)
    .await?;

    Ok(Seed { cpu, gpu, case })
}

fn configuration_body(seed: &Seed) -> Value {
    json!({
        "components": [
            { "category": "cpu", "component_id": seed.cpu },
            { "category": "gpu", "component_id": seed.gpu }
        ]
    })
}

#[tokio::test]
async fn el_dashboard_sin_eventos_no_expone_datos_personales() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;

    let (status, body) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let mut keys: Vec<&str> = body
        .as_object()
        .map(|object| object.keys().map(String::as_str).collect())
        .unwrap_or_default();
    keys.sort_unstable();
    assert_eq!(
        keys,
        vec![
            "budget_ranges",
            "compatibility_errors",
            "data_coverage",
            "most_queried_games",
            "most_selected_components",
            "notes",
        ],
        "el dashboard solo publica agregados anónimos"
    );
    assert!(
        !body.to_string().contains("public_id"),
        "el dashboard no debe exponer enlaces de configuraciones"
    );

    assert_eq!(body["most_selected_components"], json!([]));
    assert_eq!(body["compatibility_errors"], json!([]));
    assert_eq!(body["most_queried_games"], json!([]));
    assert_eq!(body["data_coverage"]["total"], 0);
    assert_eq!(
        body["budget_ranges"]
            .as_array()
            .map(Vec::len)
            .unwrap_or_default(),
        6,
        "sin datos el dashboard conserva las bandas de presupuesto"
    );
    let notes = body["notes"].to_string();
    assert!(notes.contains("datos personales"));
    assert!(notes.contains("Todavía no hay eventos"));

    db.close().await
}

#[tokio::test]
async fn el_dashboard_agrega_piezas_errores_presupuestos_y_juegos() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seeded = seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (created, configuration) =
        post(&app, "/configurations", &configuration_body(&seeded)).await?;
    assert_eq!(created, StatusCode::CREATED);
    assert_eq!(configuration["summary"]["total_price"], 1200.0);

    // GPU de 300 mm en un gabinete de 250 mm: la regla 5 falla con error.
    let (checked, compatibility) = post(
        &app,
        "/compatibility",
        &json!({
            "components": [
                { "category": "gpu", "component_id": seeded.gpu },
                { "category": "case", "component_id": seeded.case }
            ]
        }),
    )
    .await?;
    assert_eq!(checked, StatusCode::OK);
    let expected_code = compatibility["results"]
        .as_array()
        .and_then(|results| {
            results.iter().find_map(|result| {
                (result["severity"] == "error")
                    .then(|| result["code"].as_str().map(str::to_owned))
                    .flatten()
            })
        })
        .ok_or("la configuración de prueba debe producir un error de compatibilidad")?;

    let (simulated, _) = post(
        &app,
        "/fps/simulations",
        &json!({
            "components": [
                { "category": "cpu", "component_id": seeded.cpu },
                { "category": "gpu", "component_id": seeded.gpu }
            ],
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(simulated, StatusCode::OK);

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let components = dashboard["most_selected_components"]
        .as_array()
        .ok_or("falta most_selected_components")?;
    let cpu = components
        .iter()
        .find(|entry| entry["component_id"] == seeded.cpu)
        .ok_or("falta la CPU elegida")?;
    assert_eq!(cpu["category"], "cpu");
    assert_eq!(cpu["name"], "Ryzen 7 9800X3D");
    assert_eq!(cpu["selections"], 1);

    let errors = dashboard["compatibility_errors"]
        .as_array()
        .ok_or("falta compatibility_errors")?;
    assert!(
        errors.iter().any(|entry| entry["code"] == expected_code),
        "el dashboard debe contar el error de compatibilidad"
    );

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let total: i64 = ranges
        .iter()
        .filter_map(|range| range["configurations"].as_i64())
        .sum();
    assert_eq!(total, 1);
    let band = ranges
        .iter()
        .find(|range| range["configurations"] == 1)
        .ok_or("falta la banda con la configuración")?;
    assert_eq!(band["label"], "1000 a 1499 USD");

    let games = dashboard["most_queried_games"]
        .as_array()
        .ok_or("falta most_queried_games")?;
    assert_eq!(
        games.first().map(|game| &game["game"]),
        Some(&json!("Apex Legends"))
    );
    assert_eq!(games.first().map(|game| &game["queries"]), Some(&json!(1)));

    let coverage = &dashboard["data_coverage"];
    assert_eq!(coverage["total"], 1);
    let sum = coverage["direct"].as_i64().unwrap_or_default()
        + coverage["estimated"].as_i64().unwrap_or_default()
        + coverage["extrapolated"].as_i64().unwrap_or_default()
        + coverage["insufficient"].as_i64().unwrap_or_default();
    assert_eq!(sum, 1);

    db.close().await
}

#[tokio::test]
async fn el_dashboard_limita_listas_y_omite_texto_libre_heredado() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seeded = seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    // Un juego simulado con PII en el nombre no debe quedar registrado.
    let (simulated, _) = post(
        &app,
        "/fps/simulations",
        &json!({
            "components": [
                { "category": "cpu", "component_id": seeded.cpu },
                { "category": "gpu", "component_id": seeded.gpu }
            ],
            "games": ["otro.correo@example.com"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(simulated, StatusCode::OK);

    let leaked: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM usage_events \
         WHERE event_type = 'fps_estimate' AND payload->>'game' = $1",
    )
    .bind("otro.correo@example.com")
    .fetch_one(&db.pool)
    .await?;
    assert_eq!(leaked, 0, "el texto libre con PII no se guarda");

    // Un juego real escrito en minúsculas se guarda con el nombre canónico.
    let (simulated, _) = post(
        &app,
        "/fps/simulations",
        &json!({
            "components": [
                { "category": "cpu", "component_id": seeded.cpu },
                { "category": "gpu", "component_id": seeded.gpu }
            ],
            "games": ["apex legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(simulated, StatusCode::OK);

    let stored: Vec<String> = sqlx::query_scalar(
        "SELECT payload->>'game' FROM usage_events WHERE event_type = 'fps_estimate'",
    )
    .fetch_all(&db.pool)
    .await?;
    assert!(stored.iter().any(|game| game == "Apex Legends"));
    assert!(!stored.iter().any(|game| game == "apex legends"));

    // Doce juegos nuevos del catálogo, cada uno con una consulta.
    for index in 1..=12 {
        let name = format!("Juego de prueba {index:02}");
        sqlx::query("INSERT INTO games (name) VALUES ($1)")
            .bind(&name)
            .execute(&db.pool)
            .await?;
        sqlx::query("INSERT INTO usage_events (event_type, payload) VALUES ('fps_estimate', $1)")
            .bind(json!({ "game": name, "origin": "estimated" }))
            .execute(&db.pool)
            .await?;
    }

    // Eventos heredados con datos personales en el juego y en el código.
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) \
         SELECT 'fps_estimate', \
                jsonb_build_object('game', 'ana.perez@example.com', 'origin', 'estimated') \
         FROM generate_series(1, 100)",
    )
    .execute(&db.pool)
    .await?;
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('compatibility_error', $1)",
    )
    .bind(json!({ "rule": 5, "code": "ana.perez@example.com" }))
    .execute(&db.pool)
    .await?;
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('compatibility_error', $1)",
    )
    .bind(json!({ "rule": 5, "code": "gpu_length" }))
    .execute(&db.pool)
    .await?;

    for total in [499.99_f64, 3000.0, 3500.0] {
        sqlx::query(
            "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1)",
        )
        .bind(json!({ "total_price": total }))
        .execute(&db.pool)
        .await?;
    }

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);
    assert!(
        !dashboard.to_string().contains("example.com"),
        "ningún campo del dashboard publica datos personales heredados"
    );

    let games = dashboard["most_queried_games"]
        .as_array()
        .ok_or("falta most_queried_games")?;
    assert_eq!(games.len(), 10, "cada lista conserva el límite TOP 10");
    assert_eq!(
        games.first().map(|game| &game["game"]),
        Some(&json!("Apex Legends"))
    );

    let errors = dashboard["compatibility_errors"]
        .as_array()
        .ok_or("falta compatibility_errors")?;
    assert!(errors.iter().any(|entry| entry["code"] == "gpu_length"));
    assert!(
        !errors
            .iter()
            .any(|entry| entry["code"] == "ana.perez@example.com")
    );

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let first = ranges
        .iter()
        .find(|range| range["label"] == "Menos de 500 USD")
        .ok_or("falta la primera banda")?;
    assert_eq!(first["configurations"], 1);
    let last = ranges
        .iter()
        .find(|range| range["label"] == "3000 USD o más")
        .ok_or("falta la banda de 3000 USD o más")?;
    assert_eq!(last["configurations"], 2);

    db.close().await
}

#[tokio::test]
async fn duplicar_una_configuracion_tambien_cuenta_para_el_dashboard() -> Result<(), Box<dyn Error>>
{
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seeded = seed(&db.pool).await?;
    let app = router(db.pool.clone(), None)?;

    let (created, configuration) =
        post(&app, "/configurations", &configuration_body(&seeded)).await?;
    assert_eq!(created, StatusCode::CREATED);
    let public_id = configuration["public_id"]
        .as_str()
        .ok_or("la configuración debe traer public_id")?;

    let (duplicated, _) = post(
        &app,
        &format!("/configurations/{public_id}/duplicate"),
        &json!({}),
    )
    .await?;
    assert_eq!(duplicated, StatusCode::CREATED);

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);
    let components = dashboard["most_selected_components"]
        .as_array()
        .ok_or("falta most_selected_components")?;
    let cpu = components
        .iter()
        .find(|entry| entry["component_id"] == seeded.cpu)
        .ok_or("falta la CPU elegida")?;
    assert_eq!(cpu["selections"], 2, "la copia también es una elección");

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let total: i64 = ranges
        .iter()
        .filter_map(|range| range["configurations"].as_i64())
        .sum();
    assert_eq!(total, 2, "la copia también observa su presupuesto");

    db.close().await
}

#[tokio::test]
async fn el_dashboard_solo_publica_pares_canonicos_y_conserva_el_top_10()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;

    let canonical = [
        (1, "cpu_socket"),
        (2, "memory_type"),
        (3, "memory_modules"),
        (3, "memory_capacity"),
        (4, "case_form_factor"),
        (5, "gpu_length"),
        (6, "cooler_clearance"),
        (7, "cooler_socket"),
        (8, "psu_power"),
        (9, "psu_connectors"),
        (10, "storage_slots"),
        (10, "m2_slots"),
        (10, "sata_ports"),
        (11, "integrated_graphics"),
    ];
    for (rule, code) in canonical {
        sqlx::query(
            "INSERT INTO usage_events (event_type, payload) \
             VALUES ('compatibility_error', $1::jsonb)",
        )
        .bind(json!({ "rule": rule, "code": code }))
        .execute(&db.pool)
        .await?;
    }

    // Heredados con forma de identificador que no son pares del validador.
    for (rule, code) in [(5, "ana_perez"), (5, "psu_power")] {
        sqlx::query(
            "INSERT INTO usage_events (event_type, payload) \
             SELECT 'compatibility_error', $1::jsonb FROM generate_series(1, 50)",
        )
        .bind(json!({ "rule": rule, "code": code }))
        .execute(&db.pool)
        .await?;
    }

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let errors = dashboard["compatibility_errors"]
        .as_array()
        .ok_or("falta compatibility_errors")?;
    assert_eq!(errors.len(), 10, "el TOP 10 se aplica después de filtrar");
    assert_eq!(errors[0]["rule"], 1);
    assert_eq!(errors[0]["code"], "cpu_socket");
    assert!(
        !errors.iter().any(|entry| entry["rule"] == 11),
        "los pares canónicos sobrantes quedan fuera del TOP 10"
    );

    let published = errors
        .iter()
        .map(|entry| {
            (
                entry["rule"].as_u64().unwrap_or_default() as u8,
                entry["code"].as_str().unwrap_or_default().to_owned(),
            )
        })
        .collect::<Vec<_>>();
    for pair in &published {
        assert!(
            canonical.contains(&(pair.0, pair.1.as_str())),
            "par no canónico publicado: {}/{}",
            pair.0,
            pair.1
        );
    }

    db.close().await
}

#[tokio::test]
async fn el_dashboard_omite_categorias_y_origenes_heredados_sin_loguearlos()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;
    let (logs, guard) = capture_logs();

    // Categorías heredadas con forma válida pero fuera del catálogo.
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) \
         SELECT 'component_selected', $1::jsonb FROM generate_series(1, 50)",
    )
    .bind(json!({ "category": "ana_perez", "component_id": 99 }))
    .execute(&db.pool)
    .await?;
    for (category, component_id) in [("cpu", 10), ("gpu", 20)] {
        sqlx::query(
            "INSERT INTO usage_events (event_type, payload) VALUES ('component_selected', $1::jsonb)",
        )
        .bind(json!({ "category": category, "component_id": component_id }))
        .execute(&db.pool)
        .await?;
    }

    // Orígenes heredados con forma válida pero fuera del conjunto conocido.
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) \
         SELECT 'fps_estimate', $1::jsonb FROM generate_series(1, 50)",
    )
    .bind(json!({ "game": "ana_perez", "origin": "ana_perez" }))
    .execute(&db.pool)
    .await?;
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('fps_estimate', $1::jsonb)",
    )
    .bind(json!({ "game": "Apex Legends", "origin": "direct" }))
    .execute(&db.pool)
    .await?;

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    assert!(
        !dashboard.to_string().contains("ana_perez"),
        "ningún campo del dashboard publica valores heredados"
    );

    let components = dashboard["most_selected_components"]
        .as_array()
        .ok_or("falta most_selected_components")?;
    assert_eq!(components.len(), 2);
    assert_eq!(components[0]["category"], "cpu");
    assert_eq!(components[1]["category"], "gpu");

    let coverage = &dashboard["data_coverage"];
    assert_eq!(coverage["total"], 1);
    assert_eq!(coverage["direct"], 1);

    drop(guard);
    let captured = logs
        .lock()
        .map(|logs| String::from_utf8_lossy(&logs).to_string())
        .unwrap_or_default();
    assert!(
        !captured.contains("ana_perez"),
        "los logs no escriben valores crudos desconocidos"
    );

    db.close().await
}

#[tokio::test]
async fn el_dashboard_omite_presupuestos_fuera_de_rango_sin_romperse() -> Result<(), Box<dyn Error>>
{
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;

    // Un presupuesto heredado de 400 dígitos no cabe en double precision; el
    // dashboard debe omitirlo en vez de devolver un error 500.
    let excesivo = "9".repeat(400);
    let payload = format!("{{\"total_price\": {excesivo}}}");
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
    )
    .bind(payload)
    .execute(&db.pool)
    .await?;

    // Un presupuesto legítimo se sigue contando con normalidad.
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
    )
    .bind("{\"total_price\": 1200.0}")
    .execute(&db.pool)
    .await?;

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let total: i64 = ranges
        .iter()
        .filter_map(|range| range["configurations"].as_i64())
        .sum();
    assert_eq!(
        total, 1,
        "el presupuesto fuera de rango se omite, no se cuenta ni rompe el dashboard"
    );

    let band = ranges
        .iter()
        .find(|range| range["configurations"] == 1)
        .ok_or("falta la banda con el presupuesto legítimo")?;
    assert_eq!(band["label"], "1000 a 1499 USD");

    db.close().await
}

#[tokio::test]
async fn el_dashboard_omite_decimales_extremos_sin_romperse() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;

    // Decimales heredados con cientos de dígitos: un valor diminuto que
    // desborda por abajo, uno cercano a 1 y ceros extensos. Ninguno debe romper
    // el cast a double precision, contarse ni aparecer en los logs.
    let extremos = [
        // 0.[399 ceros]1 = 1e-400: desborda por abajo el double precision.
        format!("0.{}1", "0".repeat(399)),
        // 0.[400 nueves]: 400 dígitos decimales con valor cercano a 1.
        format!("0.{}", "9".repeat(400)),
        // 0.[400 ceros]: ceros extensos a la izquierda.
        format!("0.{}", "0".repeat(400)),
        // 1234.[400 ceros]: ceros extensos a la derecha.
        format!("1234.{}", "0".repeat(400)),
    ];
    let (logs, guard) = capture_logs();
    for total in &extremos {
        let payload = format!("{{\"total_price\": {total}}}");
        sqlx::query(
            "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
        )
        .bind(payload)
        .execute(&db.pool)
        .await?;
    }

    // Un presupuesto legítimo con decimales se sigue contando.
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
    )
    .bind("{\"total_price\": 1200.0}")
    .execute(&db.pool)
    .await?;

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let total: i64 = ranges
        .iter()
        .filter_map(|range| range["configurations"].as_i64())
        .sum();
    assert_eq!(
        total, 1,
        "los decimales extremos se omiten sin romper el dashboard"
    );

    let band = ranges
        .iter()
        .find(|range| range["configurations"] == 1)
        .ok_or("falta la banda con el presupuesto legítimo")?;
    assert_eq!(band["label"], "1000 a 1499 USD");

    drop(guard);
    let captured = logs
        .lock()
        .map(|logs| String::from_utf8_lossy(&logs).to_string())
        .unwrap_or_default();
    assert!(
        !captured.contains("000000000000000000") && !captured.contains("999999999999999999"),
        "los logs no escriben el presupuesto heredado"
    );

    db.close().await
}

#[tokio::test]
async fn el_dashboard_cuenta_los_presupuestos_legitimos_en_las_fronteras()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;

    // Fronteras exactas de cada banda y el entero más grande que sigue siendo
    // legítimo (15 dígitos): todos deben contarse sin desbordar.
    for total in [0.0_f64, 499.99, 500.0, 999.99, 1000.0, 3000.0] {
        sqlx::query(
            "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
        )
        .bind(json!({ "total_price": total }))
        .execute(&db.pool)
        .await?;
    }
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
    )
    .bind(json!({ "total_price": 999_999_999_999_999.0 }))
    .execute(&db.pool)
    .await?;

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let configurations = |label: &str| -> i64 {
        ranges
            .iter()
            .find(|range| range["label"] == label)
            .and_then(|range| range["configurations"].as_i64())
            .unwrap_or_default()
    };

    assert_eq!(configurations("Menos de 500 USD"), 2);
    assert_eq!(configurations("500 a 999 USD"), 2);
    assert_eq!(configurations("1000 a 1499 USD"), 1);
    assert_eq!(
        configurations("3000 USD o más"),
        2,
        "3000.0 y el entero máximo legítimo caen en la última banda"
    );

    db.close().await
}

#[tokio::test]
async fn el_dashboard_cuenta_decimales_legitimos_en_el_limite() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;

    // El límite de 15 decimales: un valor con 15 decimales se cuenta, uno con
    // 16 se omite sin romper el dashboard.
    let limite = format!("{{\"total_price\": 0.{}1}}", "0".repeat(14));
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
    )
    .bind(limite)
    .execute(&db.pool)
    .await?;

    let excedente = format!("{{\"total_price\": 0.{}1}}", "0".repeat(15));
    sqlx::query(
        "INSERT INTO usage_events (event_type, payload) VALUES ('budget_observed', $1::jsonb)",
    )
    .bind(excedente)
    .execute(&db.pool)
    .await?;

    let (status, dashboard) = get(&app, "/dashboard").await?;
    assert_eq!(status, StatusCode::OK);

    let ranges = dashboard["budget_ranges"]
        .as_array()
        .ok_or("falta budget_ranges")?;
    let first = ranges
        .iter()
        .find(|range| range["label"] == "Menos de 500 USD")
        .ok_or("falta la primera banda")?;
    assert_eq!(
        first["configurations"], 1,
        "el decimal con 15 dígitos se cuenta; el de 16 se omite"
    );

    db.close().await
}

#[tokio::test]
async fn el_reporte_de_una_configuracion_incluye_nota_y_fuente() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seeded = seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (created, configuration) =
        post(&app, "/configurations", &configuration_body(&seeded)).await?;
    assert_eq!(created, StatusCode::CREATED);
    let public_id = configuration["public_id"]
        .as_str()
        .ok_or("la configuración debe traer public_id")?
        .to_owned();

    let (status, report) = post(
        &app,
        "/reports/configurations",
        &json!({
            "public_id": public_id,
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::OK);

    assert_eq!(report["configuration"]["public_id"], public_id);
    assert_eq!(report["configuration"]["summary"]["total_price"], 1200.0);
    assert_eq!(report["sources"], json!(["dataset"]));
    let notes = report["notes"].to_string();
    assert!(
        notes.contains("estimados"),
        "el reporte siempre incluye la nota de FPS estimados"
    );
    assert!(notes.contains("dataset"));
    assert!(
        report["compatibility"]["status"].is_string(),
        "el reporte incluye el estado de compatibilidad"
    );
    assert!(
        report["compatibility"]["results"].is_array(),
        "el reporte incluye los resultados por regla"
    );
    assert!(
        report["compatibility"]["consumption"].is_object(),
        "el reporte incluye el consumo estimado"
    );
    assert_eq!(
        report["fps"]["results"]
            .as_array()
            .map(Vec::len)
            .unwrap_or_default(),
        1
    );

    db.close().await
}

#[tokio::test]
async fn el_reporte_rechaza_enlaces_invalidos_y_desconocidos() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), Some(model()?))?;

    let (invalid, body) = post(
        &app,
        "/reports/configurations",
        &json!({
            "public_id": "no-es-uuid",
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(invalid, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "invalid_public_id");

    let (missing, body) = post(
        &app,
        "/reports/configurations",
        &json!({
            "public_id": "0e7aad7b-0d9b-4e0b-9d2d-9c3c7b9a1f11",
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(missing, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");

    let (without_id, body) = post(
        &app,
        "/reports/configurations",
        &json!({
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(without_id, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "missing_public_id");

    db.close().await
}

#[tokio::test]
async fn el_reporte_sin_modelo_de_fps_responde_503() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seeded = seed(&db.pool).await?;
    let app = router(db.pool.clone(), None)?;

    let (created, configuration) =
        post(&app, "/configurations", &configuration_body(&seeded)).await?;
    assert_eq!(created, StatusCode::CREATED);
    let public_id = configuration["public_id"]
        .as_str()
        .ok_or("la configuración debe traer public_id")?
        .to_owned();

    let (status, body) = post(
        &app,
        "/reports/configurations",
        &json!({
            "public_id": public_id,
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(body["code"], "fps_model_unavailable");

    db.close().await
}
