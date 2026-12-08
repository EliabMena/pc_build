//! Pruebas HTTP de configuraciones (spec 2.3) con PostgreSQL real.
//!
//! Cada prueba crea un esquema temporal dentro de la base indicada por
//! `TEST_DATABASE_URL`. Nunca se usa `DATABASE_URL`: la base de desarrollo no
//! se toca. Sin `TEST_DATABASE_URL` las pruebas se omiten, salvo en CI o con
//! `REQUIRE_TEST_DATABASE`, donde la falta de base falla.

use std::{
    error::Error,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Method, Request, StatusCode, header},
};
use pc_builder_api::{Config, MIGRATOR, app_with};
use serde_json::{Value, json};
use sqlx::{Connection, PgConnection, PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 43000);

static NEXT_SCHEMA: AtomicU64 = AtomicU64::new(0);

struct TestDb {
    url: String,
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
            "cfg_23_{}_{}",
            std::process::id(),
            NEXT_SCHEMA.fetch_add(1, Ordering::SeqCst)
        );
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA \"{schema}\"")))
            .execute(&mut admin)
            .await?;

        let pool = pool_in_schema(&url, &schema).await?;
        MIGRATOR.run(&pool).await?;

        Ok(Some(Self {
            url,
            pool,
            admin,
            schema,
        }))
    }

    /// Segundo grupo de conexiones al mismo esquema, como otro navegador.
    async fn another_pool(&self) -> Result<PgPool, sqlx::Error> {
        pool_in_schema(&self.url, &self.schema).await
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
            panic!("falta TEST_DATABASE_URL: las pruebas de configuraciones no se omiten en CI")
        }
        _ => {
            eprintln!("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de configuraciones");
            None
        }
    }
}

fn router(pool: PgPool) -> Result<Router, Box<dyn Error>> {
    Ok(app_with(pool, Config::new(1, 10_000)?)?)
}

fn request(method: Method, uri: &str) -> Result<Request<Body>, axum::http::Error> {
    let mut request = Request::builder()
        .method(method)
        .uri(uri)
        .body(Body::empty())?;
    request.extensions_mut().insert(ConnectInfo(PEER));
    Ok(request)
}

fn raw_post(content_type: Option<&str>, body: &str) -> Result<Request<Body>, axum::http::Error> {
    let mut builder = Request::builder()
        .method(Method::POST)
        .uri("/configurations");
    if let Some(value) = content_type {
        builder = builder.header(header::CONTENT_TYPE, value);
    }
    let mut request = builder.body(Body::from(body.to_owned()))?;
    request.extensions_mut().insert(ConnectInfo(PEER));
    Ok(request)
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

/// Envía una petición y devuelve el estado, el `Content-Type` y el cuerpo sin
/// interpretarlo, para comprobar rechazos que podrían no ser JSON.
async fn send_raw(
    app: &Router,
    request: Request<Body>,
) -> Result<(StatusCode, Option<String>, Vec<u8>), Box<dyn Error>> {
    let response = app.clone().oneshot(request).await?;
    let status = response.status();
    let content_type = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let bytes = to_bytes(response.into_body(), 8 << 20).await?;
    Ok((status, content_type, bytes.to_vec()))
}

async fn get(app: &Router, uri: &str) -> Result<(StatusCode, Value), Box<dyn Error>> {
    send(app, request(Method::GET, uri)?).await
}

async fn post(
    app: &Router,
    uri: &str,
    body: &Value,
) -> Result<(StatusCode, Value), Box<dyn Error>> {
    send(app, json_request(Method::POST, uri, body)?).await
}

struct NewComponent<'a> {
    category: &'a str,
    brand: &'a str,
    name: &'a str,
    price: Option<f64>,
    model_key: Option<&'a str>,
    record: &'a str,
}

async fn insert_component(
    pool: &PgPool,
    source: i64,
    component: NewComponent<'_>,
) -> Result<i64, Box<dyn Error>> {
    let price = match component.price {
        Some(value) => format!("{value:.2}"),
        None => "NULL".to_owned(),
    };
    let sql = format!(
        "INSERT INTO components \
         (category, brand, name, reference_price, model_key, source_id, source_record_id) \
         VALUES ($1, $2, $3, {price}, $4, $5, $6) RETURNING id"
    );
    let id = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql))
        .bind(component.category)
        .bind(component.brand)
        .bind(component.name)
        .bind(component.model_key)
        .bind(source)
        .bind(component.record)
        .fetch_one(pool)
        .await?;
    Ok(id)
}

struct Seed {
    cpu: i64,
    cpu_sin_tdp: i64,
    motherboard: i64,
    memory: i64,
    gpu: i64,
    gpu_sin_precio: i64,
    psu: i64,
    case: i64,
    cooler: i64,
    storage_nvme: i64,
    storage_sata: i64,
}

async fn seed(pool: &PgPool) -> Result<Seed, Box<dyn Error>> {
    let source = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (code, name, source_url, license) \
         VALUES ('pruebas', 'Pruebas', 'https://example.test', 'CC0') RETURNING id",
    )
    .fetch_one(pool)
    .await?;

    let cpu = insert_component(
        pool,
        source,
        NewComponent {
            category: "cpu",
            brand: "AMD",
            name: "Ryzen 7 9800X3D",
            price: Some(300.00),
            model_key: Some("cpu_amd"),
            record: "cpu-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'am5', 120, 'true')",
    )
    .bind(cpu)
    .execute(pool)
    .await?;

    let cpu_sin_tdp = insert_component(
        pool,
        source,
        NewComponent {
            category: "cpu",
            brand: "Intel",
            name: "Core i5-14600K",
            price: Some(250.00),
            model_key: None,
            record: "cpu-2",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'lga1700', NULL, 'true')",
    )
    .bind(cpu_sin_tdp)
    .execute(pool)
    .await?;

    let motherboard = insert_component(
        pool,
        source,
        NewComponent {
            category: "motherboard",
            brand: "ASUS",
            name: "ROG Strix B650",
            price: Some(200.00),
            model_key: Some("mobo_asus"),
            record: "mb-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO motherboard_specs (component_id, socket, memory_type, form_factor) \
         VALUES ($1, 'am5', 'ddr5', 'atx')",
    )
    .bind(motherboard)
    .execute(pool)
    .await?;

    let memory = insert_component(
        pool,
        source,
        NewComponent {
            category: "memory",
            brand: "Corsair",
            name: "Vengeance DDR5 32GB",
            price: Some(100.00),
            model_key: Some("ram_rgb"),
            record: "mem-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO memory_specs \
         (component_id, memory_type, module_count, capacity_gb, speed_mhz, lighting) \
         VALUES ($1, 'ddr5', 2, 32, 6000, TRUE)",
    )
    .bind(memory)
    .execute(pool)
    .await?;

    let gpu = insert_component(
        pool,
        source,
        NewComponent {
            category: "gpu",
            brand: "ASUS",
            name: "GeForce RTX 4070",
            price: Some(600.00),
            model_key: Some("gpu_nvidia"),
            record: "gpu-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO gpu_specs (component_id, chip_manufacturer, length_mm, power_consumption_w) \
         VALUES ($1, 'nvidia', 300, 200)",
    )
    .bind(gpu)
    .execute(pool)
    .await?;

    let gpu_sin_precio = insert_component(
        pool,
        source,
        NewComponent {
            category: "gpu",
            brand: "MSI",
            name: "GeForce RTX 4060",
            price: None,
            model_key: Some("gpu_nvidia"),
            record: "gpu-2",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO gpu_specs (component_id, chip_manufacturer, length_mm, power_consumption_w) \
         VALUES ($1, 'nvidia', 200, 180)",
    )
    .bind(gpu_sin_precio)
    .execute(pool)
    .await?;

    let psu = insert_component(
        pool,
        source,
        NewComponent {
            category: "psu",
            brand: "Corsair",
            name: "RM750",
            price: Some(90.00),
            model_key: Some("psu_generic"),
            record: "psu-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO psu_specs (component_id, wattage_w, efficiency_certification) \
         VALUES ($1, 750, 'gold')",
    )
    .bind(psu)
    .execute(pool)
    .await?;

    let case = insert_component(
        pool,
        source,
        NewComponent {
            category: "case",
            brand: "Lian Li",
            name: "Lancool 216",
            price: Some(80.00),
            model_key: Some("case_midtower"),
            record: "case-1",
        },
    )
    .await?;
    sqlx::query("INSERT INTO case_specs (component_id) VALUES ($1)")
        .bind(case)
        .execute(pool)
        .await?;

    let cooler = insert_component(
        pool,
        source,
        NewComponent {
            category: "cooler",
            brand: "Noctua",
            name: "NH-D15",
            price: Some(70.00),
            model_key: Some("cooler_air"),
            record: "cooler-1",
        },
    )
    .await?;
    sqlx::query("INSERT INTO cooler_specs (component_id, cooler_type) VALUES ($1, 'air')")
        .bind(cooler)
        .execute(pool)
        .await?;

    let storage_nvme = insert_component(
        pool,
        source,
        NewComponent {
            category: "storage",
            brand: "Samsung",
            name: "990 Pro 1TB",
            price: Some(60.00),
            model_key: Some("ssd_m2_nvme"),
            record: "storage-1",
        },
    )
    .await?;
    sqlx::query("INSERT INTO storage_specs (component_id, interface, form_factor) VALUES ($1, 'nvme', 'm2')")
        .bind(storage_nvme)
        .execute(pool)
        .await?;

    let storage_sata = insert_component(
        pool,
        source,
        NewComponent {
            category: "storage",
            brand: "Crucial",
            name: "MX500 1TB",
            price: Some(40.00),
            model_key: Some("ssd_sata_25"),
            record: "storage-2",
        },
    )
    .await?;
    sqlx::query("INSERT INTO storage_specs (component_id, interface, form_factor) VALUES ($1, 'sata', '2.5')")
        .bind(storage_sata)
        .execute(pool)
        .await?;

    Ok(Seed {
        cpu,
        cpu_sin_tdp,
        motherboard,
        memory,
        gpu,
        gpu_sin_precio,
        psu,
        case,
        cooler,
        storage_nvme,
        storage_sata,
    })
}

fn full_build(seed: &Seed) -> Value {
    json!({
        "components": [
            {"category": "motherboard", "component_id": seed.motherboard},
            {"category": "cpu", "component_id": seed.cpu},
            {"category": "gpu", "component_id": seed.gpu},
            {"category": "memory", "component_id": seed.memory, "quantity": 2},
            {"category": "cooler", "component_id": seed.cooler},
            {"category": "psu", "component_id": seed.psu},
            {"category": "case", "component_id": seed.case},
            {"category": "storage", "component_id": seed.storage_nvme},
            {"category": "storage", "component_id": seed.storage_sata, "quantity": 3}
        ]
    })
}

fn missing_ids(value: &Value) -> Vec<i64> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item["component_id"].as_i64())
                .collect()
        })
        .unwrap_or_default()
}

#[tokio::test]
async fn preview_resume_configuracion_sin_persistir() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;
    let antes: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM configurations")
        .fetch_one(&db.pool)
        .await?;

    let (status, preview) = post(&app, "/configurations/preview", &full_build(&seed)).await?;

    assert_eq!(status, StatusCode::OK, "{preview}");
    assert_eq!(preview["components"].as_array().map(Vec::len), Some(9));
    assert_eq!(preview["summary"]["total_price"], 1720.0);
    assert_eq!(preview["summary"]["estimated_consumption_w"], 320);
    assert!(preview.get("public_id").is_none());
    let despues: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM configurations")
        .fetch_one(&db.pool)
        .await?;
    assert_eq!(despues, antes, "el preview no persiste configuraciones");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_enlace_publico_abre_la_misma_configuracion_en_otro_navegador()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, created) = post(&app, "/configurations", &full_build(&seed)).await?;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let public_id = created["public_id"]
        .as_str()
        .ok_or("la respuesta debe incluir public_id")?;
    assert_eq!(public_id.len(), 36);

    assert_eq!(created["components"].as_array().map(Vec::len), Some(9));
    assert_eq!(created["summary"]["total_price"], 1720.0);
    assert_eq!(created["summary"]["price_complete"], true);
    assert_eq!(created["summary"]["estimated_consumption_w"], 320);
    assert_eq!(created["summary"]["consumption_complete"], true);
    assert_eq!(
        created["summary"]["consumption_partial"], true,
        "el estimado de 2.3 solo suma CPU y GPU; la respuesta debe declararlo parcial"
    );
    assert_eq!(
        created["summary"]["missing_prices"]
            .as_array()
            .map(Vec::len),
        Some(0)
    );

    let memory = created["components"]
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .find(|item| item["component"]["name"] == "Vengeance DDR5 32GB")
        })
        .ok_or("falta la memoria en la configuración")?;
    assert_eq!(memory["quantity"], 2);
    assert_eq!(memory["modules"], 4, "2 kits de 2 módulos");

    let (status, one_kit) = post(
        &app,
        "/configurations",
        &json!({
            "components": [
                {"category": "memory", "component_id": seed.memory, "quantity": 1}
            ]
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::CREATED, "{one_kit}");
    assert_eq!(
        one_kit["components"][0]["modules"], 2,
        "1 kit de 2 módulos son 2 módulos"
    );

    // Otro grupo de conexiones: la configuración vive en PostgreSQL, no en la
    // sesión del navegador que la creó.
    let other_pool = db.another_pool().await?;
    let other_app = router(other_pool.clone())?;
    let (status, fetched) = get(&other_app, &format!("/configurations/{public_id}")).await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        fetched, created,
        "el enlace debe abrir exactamente lo guardado"
    );
    other_pool.close().await;

    let (status, body) = get(&app, "/configurations/00000000-0000-4000-8000-000000000000").await?;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");

    let (status, body) = get(&app, "/configurations/no-es-un-uuid").await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "invalid_public_id");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn duplicar_conserva_las_piezas_y_genera_otro_enlace() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, original) = post(&app, "/configurations", &full_build(&seed)).await?;
    assert_eq!(status, StatusCode::CREATED);
    let original_id = original["public_id"]
        .as_str()
        .ok_or("falta public_id")?
        .to_owned();

    let (status, duplicate) = send(
        &app,
        request(
            Method::POST,
            &format!("/configurations/{original_id}/duplicate"),
        )?,
    )
    .await?;
    assert_eq!(status, StatusCode::CREATED, "{duplicate}");
    let duplicate_id = duplicate["public_id"]
        .as_str()
        .ok_or("falta public_id de la copia")?;
    assert_ne!(duplicate_id, original_id);
    assert_eq!(duplicate["components"], original["components"]);
    assert_eq!(duplicate["summary"], original["summary"]);

    let (_, unchanged) = get(&app, &format!("/configurations/{original_id}")).await?;
    assert_eq!(unchanged, original, "duplicar no altera el original");

    let (status, body) = send(
        &app,
        request(
            Method::POST,
            "/configurations/00000000-0000-4000-8000-000000000000/duplicate",
        )?,
    )
    .await?;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");

    let (status, body) = send(
        &app,
        request(Method::POST, "/configurations/no-es-un-uuid/duplicate")?,
    )
    .await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "invalid_public_id");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_resumen_avisa_precios_y_consumos_faltantes() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, created) = post(
        &app,
        "/configurations",
        &json!({
            "components": [
                {"category": "cpu", "component_id": seed.cpu_sin_tdp},
                {"category": "gpu", "component_id": seed.gpu_sin_precio}
            ]
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::CREATED, "{created}");

    assert_eq!(created["summary"]["total_price"], 250.0);
    assert_eq!(created["summary"]["price_complete"], false);
    assert_eq!(
        missing_ids(&created["summary"]["missing_prices"]),
        vec![seed.gpu_sin_precio]
    );
    assert_eq!(created["summary"]["estimated_consumption_w"], 180);
    assert_eq!(created["summary"]["consumption_complete"], false);
    assert_eq!(
        missing_ids(&created["summary"]["missing_consumption"]),
        vec![seed.cpu_sin_tdp]
    );
    assert_eq!(
        created["summary"]["missing_prices"][0]["name"], "GeForce RTX 4060",
        "el aviso debe identificar la pieza sin precio"
    );

    let (status, empty) = post(&app, "/configurations", &json!({"components": []})).await?;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(empty["summary"]["total_price"], 0.0);
    assert_eq!(empty["summary"]["price_complete"], true);
    assert!(empty["summary"]["estimated_consumption_w"].is_null());
    assert_eq!(
        empty["summary"]["missing_consumption"]
            .as_array()
            .map(Vec::len),
        Some(0)
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn la_cantidad_fuera_de_rango_explica_el_limite() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, body) = post(
        &app,
        "/configurations",
        &json!({
            "components": [
                {"category": "storage", "component_id": seed.storage_nvme, "quantity": 32_768}
            ]
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "invalid_quantity");
    let message = body["message"]
        .as_str()
        .ok_or("falta el mensaje de error")?;
    assert!(
        message.contains("32767"),
        "el exceso debe indicar el máximo permitido: {message}"
    );
    assert!(
        !message.contains("mayor que cero"),
        "el exceso no debe describirse solo como mayor que cero: {message}"
    );

    let (status, created) = post(
        &app,
        "/configurations",
        &json!({
            "components": [
                {"category": "storage", "component_id": seed.storage_nvme, "quantity": 32_767}
            ]
        }),
    )
    .await?;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "el máximo debe aceptarse: {created}"
    );
    assert_eq!(created["components"][0]["quantity"], 32_767);

    let (status, body) = post(
        &app,
        "/configurations",
        &json!({
            "components": [
                {"category": "storage", "component_id": seed.storage_nvme, "quantity": 0}
            ]
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "invalid_quantity");
    let message = body["message"]
        .as_str()
        .ok_or("falta el mensaje de error")?;
    assert!(
        message.contains("mayor que cero"),
        "cero debe explicar que la cantidad debe ser positiva: {message}"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn rechaza_piezas_incorrectas_y_categorias_repetidas() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let cases = [
        (
            json!({"components": [{"category": "cpu", "component_id": seed.gpu}]}),
            "component_category_mismatch",
        ),
        (
            json!({"components": [{"category": "cpu", "component_id": 999999}]}),
            "unknown_component",
        ),
        (
            json!({"components": [
                {"category": "cpu", "component_id": seed.cpu},
                {"category": "cpu", "component_id": seed.cpu_sin_tdp}
            ]}),
            "duplicate_category",
        ),
        (
            json!({"components": [
                {"category": "storage", "component_id": seed.storage_nvme},
                {"category": "storage", "component_id": seed.storage_nvme}
            ]}),
            "duplicate_component",
        ),
        (
            json!({"components": [{"category": "cpu", "component_id": seed.cpu, "quantity": 0}]}),
            "invalid_quantity",
        ),
        (
            json!({"components": [{"category": "cpu", "component_id": seed.cpu, "quantity": 2}]}),
            "invalid_quantity",
        ),
        (
            json!({"components": [{"category": "ram", "component_id": seed.memory}]}),
            "invalid_category",
        ),
        (
            json!({"components": [{"component_id": seed.cpu}]}),
            "missing_category",
        ),
        (
            json!({"components": [{"category": "cpu"}]}),
            "missing_component_id",
        ),
    ];

    for (body, code) in cases {
        let (status, response) = post(&app, "/configurations", &body).await?;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{code}: {response}");
        assert_eq!(response["code"], code);
    }

    let mut malformed = Request::builder()
        .method(Method::POST)
        .uri("/configurations")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from("{no es json"))?;
    malformed.extensions_mut().insert(ConnectInfo(PEER));
    let (status, body) = send(&app, malformed).await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "bad_request");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn los_cuerpos_invalidos_responden_en_espanol_sin_detalle_tecnico()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone())?;

    let cases = [
        (
            Some("application/json"),
            "{\"components\": [",
            StatusCode::BAD_REQUEST,
            "bad_request",
        ),
        (
            Some("application/json"),
            "{\"components\": \"no\"}",
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_body",
        ),
        (
            None,
            "{\"components\": []}",
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
        ),
        (
            Some("text/plain"),
            "{\"components\": []}",
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
        ),
    ];

    for (content_type, body, expected_status, expected_code) in cases {
        let (status, error) = send(&app, raw_post(content_type, body)?).await?;
        assert_eq!(status, expected_status, "{content_type:?}: {error}");
        assert_eq!(error["code"], expected_code, "{content_type:?}: {error}");

        let message = error["message"]
            .as_str()
            .ok_or("el error uniforme debe incluir un mensaje")?;
        assert!(
            ["petición", "cuerpo", "campos"]
                .iter()
                .any(|word| message.contains(word)),
            "el mensaje debe estar en español: {message}"
        );
        for technical in [
            "serde",
            "Json",
            "invalid type",
            "expected",
            "Failed",
            "line 1",
            "column",
        ] {
            assert!(
                !message.contains(technical),
                "el mensaje no debe exponer detalle técnico ({technical}): {message}"
            );
        }
    }

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_cuerpo_demasiado_grande_responde_error_uniforme_en_espanol()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone())?;

    // Supera el límite predeterminado de 2 MB de Axum antes de interpretar el
    // JSON; el rechazo debe mantener el mismo cuerpo de error que el resto.
    let body = format!(
        "{{\"components\":[],\"relleno\":\"{}\"}}",
        "a".repeat(3 * 1024 * 1024)
    );

    let cases = [
        (
            Some("application/json"),
            StatusCode::PAYLOAD_TOO_LARGE,
            "payload_too_large",
        ),
        (
            Some("text/plain"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
        ),
        (
            None,
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
        ),
    ];

    for (content_type, expected_status, expected_code) in cases {
        let (status, response_type, bytes) = send_raw(&app, raw_post(content_type, &body)?).await?;

        assert_eq!(
            status, expected_status,
            "{content_type:?}: el cuerpo grande debe rechazarse con el código HTTP esperado"
        );
        assert_eq!(
            response_type.as_deref(),
            Some("application/json"),
            "{content_type:?}: el rechazo debe usar el cuerpo uniforme JSON"
        );

        let parsed: Value = serde_json::from_slice(&bytes)?;
        assert_eq!(
            parsed["code"], expected_code,
            "{content_type:?}: código estable del rechazo"
        );
        let message = parsed["message"]
            .as_str()
            .ok_or("el error uniforme debe incluir un mensaje")?;
        assert!(
            ["cuerpo", "campos"]
                .iter()
                .any(|word| message.contains(word)),
            "{content_type:?}: el mensaje debe estar en español: {message}"
        );
        for technical in [
            "Failed",
            "length limit",
            "buffer",
            "Bytes",
            "DefaultBodyLimit",
            "exceeded",
        ] {
            assert!(
                !message.contains(technical),
                "{content_type:?}: el mensaje no debe exponer detalle técnico ({technical}): {message}"
            );
        }
    }

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_contrato_publica_las_configuraciones() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone())?;

    let (status, body) = get(&app, "/api-docs/openapi.json").await?;
    assert_eq!(status, StatusCode::OK);
    assert!(body["paths"]["/configurations"]["post"].is_object());
    assert!(body["paths"]["/configurations/{public_id}"]["get"].is_object());
    assert!(body["paths"]["/configurations/{public_id}/duplicate"]["post"].is_object());
    assert!(body["components"]["schemas"]["Configuration"].is_object());
    assert!(body["components"]["schemas"]["ConfigurationSummary"].is_object());
    assert!(body["components"]["schemas"]["CreateConfiguration"].is_object());

    let responses = &body["paths"]["/configurations"]["post"]["responses"];
    assert!(
        responses["415"].is_object(),
        "el contrato debe documentar el cuerpo con tipo de contenido incorrecto"
    );
    assert!(
        responses["422"].is_object(),
        "el contrato debe documentar el JSON con tipos incorrectos"
    );
    assert!(
        responses["413"].is_object(),
        "el contrato debe documentar el cuerpo que supera el tamaño permitido"
    );

    db.close().await?;
    Ok(())
}
