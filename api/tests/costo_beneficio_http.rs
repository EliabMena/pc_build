//! Pruebas HTTP del costo-beneficio (spec 2.8) con PostgreSQL real.
//!
//! Cada prueba crea un esquema temporal dentro de la base indicada por
//! `TEST_DATABASE_URL`. Nunca se usa `DATABASE_URL`: la base de desarrollo no
//! se toca. Sin `TEST_DATABASE_URL` las pruebas se omiten, salvo en CI o con
//! `REQUIRE_TEST_DATABASE`, donde la falta de base falla.

use std::{
    error::Error,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    path::Path,
    sync::{
        Arc,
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
            "value_28_{}_{}",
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
        _ if required => {
            panic!("falta TEST_DATABASE_URL: las pruebas de costo-beneficio no se omiten en CI")
        }
        _ => {
            eprintln!("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de costo-beneficio");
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

async fn send(app: &Router, request: Request<Body>) -> Result<(StatusCode, Value), Box<dyn Error>> {
    let response = app.clone().oneshot(request).await?;
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1 << 20).await?;
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes)?
    };
    Ok((status, body))
}

async fn post(
    app: &Router,
    uri: &str,
    body: &Value,
) -> Result<(StatusCode, Value), Box<dyn Error>> {
    send(app, json_request(Method::POST, uri, body)?).await
}

/// Inserta una pieza con el identificador del artefacto del spec 2.6.
async fn insert_component(
    pool: &PgPool,
    source: i64,
    id: i64,
    category: &str,
    name: &str,
    price: Option<&str>,
    record: &str,
) -> Result<(), Box<dyn Error>> {
    sqlx::query(
        "INSERT INTO components \
         (id, category, brand, name, reference_price, source_id, source_record_id) \
         OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'Marca', $3, $4::numeric, $5, $6)",
    )
    .bind(id)
    .bind(category)
    .bind(name)
    .bind(price)
    .bind(source)
    .bind(record)
    .execute(pool)
    .await?;
    Ok(())
}

fn linea(category: &str, id: i64) -> Value {
    json!({"category": category, "component_id": id})
}

fn configuracion(label: &str) -> Value {
    json!({
        "label": label,
        "components": [
            linea("cpu", 3),
            linea("motherboard", 6001),
            linea("memory", 7001),
            linea("gpu", 19941),
            linea("case", 5001),
            linea("cooler", 7002),
            linea("psu", 7003),
            linea("storage", 5002)
        ]
    })
}

fn peticion(configuraciones: Vec<Value>) -> Value {
    json!({
        "configurations": configuraciones,
        "games": ["Apex Legends"],
        "resolution": "1080p",
        "quality": "medium"
    })
}

async fn seed(pool: &PgPool) -> Result<(), Box<dyn Error>> {
    let source = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (code, name, source_url, license) \
         VALUES ('pruebas', 'Pruebas', 'https://example.test', 'CC0') RETURNING id",
    )
    .fetch_one(pool)
    .await?;

    insert_component(
        pool,
        source,
        3,
        "cpu",
        "AMD Ryzen 5 7600X",
        Some("200.00"),
        "cpu-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        2,
        "cpu",
        "AMD Ryzen 7 7800X3D",
        Some("150.00"),
        "cpu-2",
    )
    .await?;
    insert_component(
        pool,
        source,
        6001,
        "motherboard",
        "Placa AM5",
        Some("150.00"),
        "mb-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        19941,
        "gpu",
        "Radeon RX 9060 XT",
        Some("300.00"),
        "gpu-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        19942,
        "gpu",
        "GeForce RTX 5070 Ti larga",
        Some("500.00"),
        "gpu-2",
    )
    .await?;
    insert_component(
        pool,
        source,
        19949,
        "gpu",
        "Radeon RX 6600",
        Some("100.00"),
        "gpu-3",
    )
    .await?;
    insert_component(
        pool,
        source,
        19951,
        "gpu",
        "GeForce RTX 5060 Ti",
        Some("400.00"),
        "gpu-4",
    )
    .await?;
    insert_component(
        pool,
        source,
        19944,
        "gpu",
        "Radeon RX 9070 XT",
        Some("900.00"),
        "gpu-5",
    )
    .await?;
    insert_component(
        pool,
        source,
        5001,
        "case",
        "Gabinete ATX",
        Some("100.00"),
        "case-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        5002,
        "storage",
        "SSD sin precio",
        None,
        "storage-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        7001,
        "memory",
        "Memoria DDR5 32 GB",
        Some("100.00"),
        "mem-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        7002,
        "cooler",
        "Cooler de aire",
        Some("80.00"),
        "cooler-1",
    )
    .await?;
    insert_component(
        pool,
        source,
        7003,
        "psu",
        "Fuente 750 W",
        Some("120.00"),
        "psu-1",
    )
    .await?;

    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES (3, 'am5', 105, false), (2, 'lga1700', 120, true)",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO motherboard_specs \
         (component_id, socket, memory_type, form_factor, memory_slots, max_memory_gb, \
          m2_slots, sata_ports) \
         VALUES (6001, 'am5', 'ddr5', 'atx', 4, 128, 2, 4)",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO gpu_specs \
         (component_id, chip_manufacturer, length_mm, power_consumption_w) \
         VALUES (19941, 'amd', 200, 250), (19942, 'nvidia', 300, 350), \
                (19949, 'amd', 180, 130), (19951, 'nvidia', 170, 180), \
                (19944, 'amd', 200, 260)",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO case_specs \
         (component_id, supported_motherboard_form_factors, max_gpu_length_mm, \
          max_cooler_height_mm) \
         VALUES (5001, ARRAY['atx'], 250, 160)",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO memory_specs \
         (component_id, memory_type, module_count, capacity_gb, speed_mhz) \
         VALUES (7001, 'ddr5', 2, 32, 6000)",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO cooler_specs \
         (component_id, cooler_type, air_height_mm, supported_sockets) \
         VALUES (7002, 'air', 150, ARRAY['am5'])",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO psu_specs (component_id, wattage_w, efficiency_certification) \
         VALUES (7003, 750, 'gold')",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO storage_specs (component_id, interface, form_factor) \
         VALUES (5002, 'nvme', 'm2')",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO component_power_connectors (component_id, connector_type, quantity) \
         VALUES (19941, '8_pin_pcie', 1), (19942, '8_pin_pcie', 2), \
                (19949, '8_pin_pcie', 1), (19951, '8_pin_pcie', 1), \
                (19944, '8_pin_pcie', 2), (7003, '8_pin_pcie', 2)",
    )
    .execute(pool)
    .await?;

    let game = sqlx::query_scalar::<_, i64>(
        "INSERT INTO games (name) VALUES ('Apex Legends') RETURNING id",
    )
    .fetch_one(pool)
    .await?;
    sqlx::query(
        "INSERT INTO fps_benchmarks \
         (gpu_id, cpu_id, game_id, resolution, quality, fps_min, fps_max, \
          source_id, measurement_type) \
         VALUES (19941, 3, $1, '1920x1080', 'medium', 90, 110, $2, 'measured')",
    )
    .bind(game)
    .bind(source)
    .execute(pool)
    .await?;

    Ok(())
}

fn cerca(actual: &Value, esperado: f64) -> bool {
    actual
        .as_f64()
        .is_some_and(|value| (value - esperado).abs() < 0.01)
}

#[tokio::test]
async fn compara_tres_configuraciones_con_precio_por_fps_y_por_punto() -> Result<(), Box<dyn Error>>
{
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![
            configuracion("Base"),
            configuracion("Alternativa A"),
            configuracion("Alternativa B"),
        ]),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    assert_eq!(response["resolution"], "1920x1080");
    assert_eq!(response["quality"], "medium");

    let configurations = response["configurations"]
        .as_array()
        .ok_or("faltan configuraciones")?;
    assert_eq!(configurations.len(), 3);
    assert_eq!(configurations[0]["label"], "Base");
    assert_eq!(configurations[1]["label"], "Alternativa A");
    assert_eq!(configurations[2]["label"], "Alternativa B");

    let base = &configurations[0];
    assert_eq!(base["compatibility"], "compatible");
    assert!(
        cerca(&base["total_price"], 1050.0),
        "el total suma las piezas con precio: {base}"
    );
    assert_eq!(base["price_status"], "parcial");
    assert_eq!(
        base["missing_prices"].as_array().map(|items| items.len()),
        Some(1)
    );
    assert_eq!(base["missing_prices"][0]["component_id"], 5002);
    assert!(
        cerca(&base["performance_points"], 1821.36),
        "puntos = CPU 216.31 + GPU 1605.05: {base}"
    );
    assert!(
        cerca(&base["price_per_point"], 0.2745),
        "solo CPU y GPU aportan puntos y precio: 500 / 1821.3 = 0.2745: {base}"
    );
    assert_eq!(base["games"][0]["status"], "ok");
    assert_eq!(base["games"][0]["label"], "Estimado");
    assert!(cerca(&base["games"][0]["fps"]["point"], 100.0));
    assert!(
        cerca(&base["games"][0]["price_per_fps"], 5.0),
        "el FPS depende de CPU y GPU: 500 / 100 FPS = 5.0: {base}"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn las_sugerencias_mejoran_la_relacion_y_conservan_la_compatibilidad()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![configuracion("Base")]),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    let base = &response["configurations"][0];

    let suggestions = base["suggestions"].as_array().ok_or("faltan sugerencias")?;
    assert!(
        !suggestions.is_empty(),
        "la configuración compatible tiene alternativas: {base}"
    );
    assert!(
        suggestions
            .iter()
            .all(|suggestion| suggestion["category"] == "gpu"),
        "el único CPU alternativo rompe el socket: {suggestions:?}"
    );
    let alternatives: Vec<i64> = suggestions
        .iter()
        .filter_map(|suggestion| suggestion["alternative"]["component_id"].as_i64())
        .collect();
    assert_eq!(
        alternatives,
        vec![19951, 19949],
        "se ordenan por relación y se descarta la GPU que no cabe: {suggestions:?}"
    );

    let mut previous = f64::MAX;
    for suggestion in suggestions {
        assert_eq!(suggestion["compatibility"], "compatible");
        assert!(
            suggestion["message"]
                .as_str()
                .is_some_and(|message| message.contains("compatibilidad validada")),
            "el mensaje no puede afirmar una validación inexistente: {suggestion}"
        );
        let improvement = suggestion["improvement_percent"]
            .as_f64()
            .ok_or("falta la mejora")?;
        assert!(improvement > 0.0 && improvement < previous);
        previous = improvement;

        let alternative = suggestion["alternative"]["component_id"]
            .as_i64()
            .ok_or("falta la alternativa")?;
        let mut components = configuracion("Validación")["components"]
            .as_array()
            .cloned()
            .ok_or("faltan piezas")?;
        for component in &mut components {
            if component["category"] == "gpu" {
                component["component_id"] = json!(alternative);
            }
        }
        let (status, check) =
            post(&app, "/compatibility", &json!({ "components": components })).await?;
        assert_eq!(status, StatusCode::OK, "{check}");
        assert_eq!(
            check["status"], "compatible",
            "la sugerencia exige compatibilidad confirmada: {check}"
        );
        assert!(
            !check["results"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|result| matches!(
                    result["severity"].as_str(),
                    Some("error" | "no_verificable")
                )),
            "la sugerencia no puede romper la compatibilidad: {check}"
        );
    }

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn no_sugiere_si_la_compatibilidad_no_esta_confirmada() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    // Sin placa, memoria, cooler ni fuente el validador no puede confirmar la
    // compatibilidad: no verificable no equivale a compatible.
    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![json!({
            "label": "Parcial",
            "components": [linea("cpu", 3), linea("gpu", 19941)]
        })]),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    let report = &response["configurations"][0];

    assert_eq!(report["compatibility"], "incompleta");
    assert_eq!(
        report["suggestions"].as_array().map(|items| items.len()),
        Some(0),
        "sin compatibilidad confirmada no hay sugerencias: {report}"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn las_piezas_sin_precio_se_excluyen_y_se_informan() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![json!({
            "components": [linea("storage", 5002)]
        })]),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    let report = &response["configurations"][0];

    assert!(report["total_price"].is_null(), "{report}");
    assert_eq!(report["price_status"], "sin_precios");
    assert_eq!(report["missing_prices"][0]["component_id"], 5002);
    assert!(
        report["missing_prices"][0]["reason"]
            .as_str()
            .is_some_and(|reason| reason.contains("precio")),
        "{report}"
    );
    assert!(report["performance_points"].is_null());
    assert!(report["price_per_point"].is_null());
    assert!(report["games"][0]["price_per_fps"].is_null());
    assert_eq!(report["games"][0]["status"], "insufficient");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn rechaza_mas_de_tres_configuraciones() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![
            configuracion("Uno"),
            configuracion("Dos"),
            configuracion("Tres"),
            configuracion("Cuatro"),
        ]),
    )
    .await?;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{response}");
    assert_eq!(response["code"], "invalid_configuration_count");
    assert!(
        response["message"]
            .as_str()
            .is_some_and(|message| message.contains("1 y 3")),
        "{response}"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn sin_modelo_de_fps_no_calcula_costo_beneficio() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), None)?;

    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![configuracion("Base")]),
    )
    .await?;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{response}");
    assert_eq!(response["code"], "fps_model_unavailable");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn rechaza_piezas_inexistentes() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/value/comparisons",
        &peticion(vec![json!({
            "components": [linea("gpu", 999999)]
        })]),
    )
    .await?;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{response}");
    assert_eq!(response["code"], "unknown_component");

    db.close().await?;
    Ok(())
}
