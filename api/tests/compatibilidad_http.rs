//! Pruebas HTTP del validador de compatibilidad (spec 2.4) con PostgreSQL real.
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

const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 44000);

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
            "cmp_24_{}_{}",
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
            panic!("falta TEST_DATABASE_URL: las pruebas de compatibilidad no se omiten en CI")
        }
        _ => {
            eprintln!("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL de compatibilidad");
            None
        }
    }
}

fn router(pool: PgPool) -> Result<Router, Box<dyn Error>> {
    Ok(app_with(pool, Config::new(1, 10_000)?)?)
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

async fn get(app: &Router, uri: &str) -> Result<(StatusCode, Value), Box<dyn Error>> {
    send(app, request(Method::GET, uri)?).await
}

async fn insert_component(
    pool: &PgPool,
    source: i64,
    category: &str,
    brand: &str,
    name: &str,
    record: &str,
) -> Result<i64, Box<dyn Error>> {
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO components (category, brand, name, source_id, source_record_id) \
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(category)
    .bind(brand)
    .bind(name)
    .bind(source)
    .bind(record)
    .fetch_one(pool)
    .await?;
    Ok(id)
}

struct Seed {
    cpu: i64,
    cpu_sin_graficos: i64,
    motherboard: i64,
    memory: i64,
    memory_ddr4: i64,
    gpu: i64,
    gpu_larga: i64,
    case: i64,
    case_estrecho: i64,
    case_sin_max_gpu: i64,
    psu: i64,
    psu_debil: i64,
    cooler: i64,
    cooler_estrecho: i64,
    storage_m2: i64,
    storage_sata: i64,
}

async fn seed(pool: &PgPool) -> Result<Seed, Box<dyn Error>> {
    let source = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (code, name, source_url, license) \
         VALUES ('pruebas', 'Pruebas', 'https://example.test', 'CC0') RETURNING id",
    )
    .fetch_one(pool)
    .await?;

    let cpu = insert_component(pool, source, "cpu", "AMD", "Ryzen 7 9800X3D", "cpu-1").await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'am5', 120, 'Radeon Graphics')",
    )
    .bind(cpu)
    .execute(pool)
    .await?;

    let cpu_sin_graficos =
        insert_component(pool, source, "cpu", "Intel", "Core i5-14600KF", "cpu-2").await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'lga1700', 125, 'false')",
    )
    .bind(cpu_sin_graficos)
    .execute(pool)
    .await?;

    let motherboard = insert_component(
        pool,
        source,
        "motherboard",
        "ASUS",
        "ROG Strix B650",
        "mb-1",
    )
    .await?;
    sqlx::query(
        "INSERT INTO motherboard_specs \
         (component_id, socket, memory_type, form_factor, memory_slots, max_memory_gb, \
          m2_slots, sata_ports) \
         VALUES ($1, 'am5', 'ddr5', 'atx', 4, 128, 2, 4)",
    )
    .bind(motherboard)
    .execute(pool)
    .await?;

    let memory = insert_component(
        pool,
        source,
        "memory",
        "Corsair",
        "Vengeance DDR5 32GB",
        "mem-1",
    )
    .await?;
    sqlx::query(
        "INSERT INTO memory_specs \
         (component_id, memory_type, module_count, capacity_gb, speed_mhz) \
         VALUES ($1, 'ddr5', 2, 32, 6000)",
    )
    .bind(memory)
    .execute(pool)
    .await?;

    let memory_ddr4 = insert_component(
        pool,
        source,
        "memory",
        "Kingston",
        "Fury DDR4 16GB",
        "mem-2",
    )
    .await?;
    sqlx::query(
        "INSERT INTO memory_specs \
         (component_id, memory_type, module_count, capacity_gb, speed_mhz) \
         VALUES ($1, 'ddr4', 2, 16, 3200)",
    )
    .bind(memory_ddr4)
    .execute(pool)
    .await?;

    let gpu = insert_component(pool, source, "gpu", "ASUS", "GeForce RTX 4070", "gpu-1").await?;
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

    let gpu_larga =
        insert_component(pool, source, "gpu", "MSI", "GeForce RTX 4090", "gpu-2").await?;
    sqlx::query(
        "INSERT INTO gpu_specs (component_id, chip_manufacturer, length_mm, power_consumption_w) \
         VALUES ($1, 'nvidia', 450, 250)",
    )
    .bind(gpu_larga)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO component_power_connectors (component_id, connector_type, quantity) \
         VALUES ($1, '8_pin_pcie', 2)",
    )
    .bind(gpu_larga)
    .execute(pool)
    .await?;

    let case = insert_component(pool, source, "case", "Lian Li", "Lancool 216", "case-1").await?;
    sqlx::query(
        "INSERT INTO case_specs \
         (component_id, supported_motherboard_form_factors, max_gpu_length_mm, \
          max_cooler_height_mm, supported_radiators_mm) \
         VALUES ($1, ARRAY['atx', 'micro_atx']::text[], 400, 165, ARRAY[240, 360]::integer[])",
    )
    .bind(case)
    .execute(pool)
    .await?;

    let case_estrecho =
        insert_component(pool, source, "case", "Silverstone", "SG13", "case-2").await?;
    sqlx::query(
        "INSERT INTO case_specs \
         (component_id, supported_motherboard_form_factors, max_gpu_length_mm, \
          max_cooler_height_mm, supported_radiators_mm) \
         VALUES ($1, ARRAY['micro_atx']::text[], 300, 150, ARRAY[240]::integer[])",
    )
    .bind(case_estrecho)
    .execute(pool)
    .await?;

    let case_sin_max_gpu =
        insert_component(pool, source, "case", "Generic", "Sin datos", "case-3").await?;
    sqlx::query(
        "INSERT INTO case_specs (component_id, supported_motherboard_form_factors) \
         VALUES ($1, ARRAY['atx']::text[])",
    )
    .bind(case_sin_max_gpu)
    .execute(pool)
    .await?;

    let psu = insert_component(pool, source, "psu", "Corsair", "RM750", "psu-1").await?;
    sqlx::query(
        "INSERT INTO psu_specs (component_id, wattage_w, efficiency_certification) \
         VALUES ($1, 750, 'gold')",
    )
    .bind(psu)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO component_power_connectors (component_id, connector_type, quantity) \
         VALUES ($1, '8_pin_pcie', 2)",
    )
    .bind(psu)
    .execute(pool)
    .await?;

    let psu_debil = insert_component(pool, source, "psu", "Generic", "300W", "psu-2").await?;
    sqlx::query(
        "INSERT INTO psu_specs (component_id, wattage_w, efficiency_certification) \
         VALUES ($1, 300, NULL)",
    )
    .bind(psu_debil)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO component_power_connectors (component_id, connector_type, quantity) \
         VALUES ($1, '8_pin_pcie', 1)",
    )
    .bind(psu_debil)
    .execute(pool)
    .await?;

    let cooler = insert_component(pool, source, "cooler", "Noctua", "NH-D15", "cooler-1").await?;
    sqlx::query(
        "INSERT INTO cooler_specs \
         (component_id, cooler_type, air_height_mm, supported_sockets) \
         VALUES ($1, 'air', 160, ARRAY['am5', 'lga1700']::text[])",
    )
    .bind(cooler)
    .execute(pool)
    .await?;

    let cooler_estrecho =
        insert_component(pool, source, "cooler", "Tall", "Torre alta", "cooler-2").await?;
    sqlx::query(
        "INSERT INTO cooler_specs \
         (component_id, cooler_type, air_height_mm, supported_sockets) \
         VALUES ($1, 'air', 180, ARRAY['lga1700']::text[])",
    )
    .bind(cooler_estrecho)
    .execute(pool)
    .await?;

    let storage_m2 = insert_component(
        pool,
        source,
        "storage",
        "Samsung",
        "990 Pro 1TB",
        "storage-1",
    )
    .await?;
    sqlx::query(
        "INSERT INTO storage_specs (component_id, interface, form_factor) \
         VALUES ($1, 'nvme', 'm2')",
    )
    .bind(storage_m2)
    .execute(pool)
    .await?;

    let storage_sata =
        insert_component(pool, source, "storage", "Crucial", "MX500 1TB", "storage-2").await?;
    sqlx::query(
        "INSERT INTO storage_specs (component_id, interface, form_factor) \
         VALUES ($1, 'sata', '2.5')",
    )
    .bind(storage_sata)
    .execute(pool)
    .await?;

    Ok(Seed {
        cpu,
        cpu_sin_graficos,
        motherboard,
        memory,
        memory_ddr4,
        gpu,
        gpu_larga,
        case,
        case_estrecho,
        case_sin_max_gpu,
        psu,
        psu_debil,
        cooler,
        cooler_estrecho,
        storage_m2,
        storage_sata,
    })
}

fn build(seed: &Seed) -> Value {
    json!({
        "components": [
            {"category": "motherboard", "component_id": seed.motherboard},
            {"category": "cpu", "component_id": seed.cpu},
            {"category": "gpu", "component_id": seed.gpu},
            {"category": "memory", "component_id": seed.memory, "quantity": 2},
            {"category": "cooler", "component_id": seed.cooler},
            {"category": "psu", "component_id": seed.psu},
            {"category": "case", "component_id": seed.case},
            {"category": "storage", "component_id": seed.storage_m2, "quantity": 2},
            {"category": "storage", "component_id": seed.storage_sata, "quantity": 2}
        ]
    })
}

fn result<'a>(report: &'a Value, rule: u8, code: &str) -> &'a Value {
    report["results"]
        .as_array()
        .and_then(|results| {
            results
                .iter()
                .find(|result| result["rule"] == rule && result["code"] == code)
        })
        .unwrap_or_else(|| panic!("falta el resultado {rule}/{code} en {report}"))
}

#[tokio::test]
async fn una_configuracion_valida_es_compatible() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, report) = post(&app, "/compatibility", &build(&seed)).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "compatible");
    assert_eq!(report["measurements"]["gpu_clearance_mm"], 100);
    assert_eq!(report["measurements"]["psu_margin_w"], 335);
    assert_eq!(result(&report, 1, "cpu_socket")["severity"], "informacion");
    assert_eq!(result(&report, 8, "psu_power")["severity"], "informacion");
    assert_eq!(result(&report, 10, "m2_slots")["severity"], "informacion");
    assert_eq!(result(&report, 10, "sata_ports")["severity"], "informacion");

    db.close().await
}

#[tokio::test]
async fn el_socket_incompatible_marca_la_configuracion() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][1]["component_id"] = json!(seed.cpu_sin_graficos);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(result(&report, 1, "cpu_socket")["severity"], "error");

    db.close().await
}

#[tokio::test]
async fn el_tipo_de_memoria_incompatible_marca_la_configuracion() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][3]["component_id"] = json!(seed.memory_ddr4);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(result(&report, 2, "memory_type")["severity"], "error");

    db.close().await
}

#[tokio::test]
async fn la_gpu_larga_no_cabe_en_el_gabinete() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][2]["component_id"] = json!(seed.gpu_larga);
    request["components"][6]["component_id"] = json!(seed.case_estrecho);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(result(&report, 5, "gpu_length")["severity"], "error");
    assert_eq!(report["measurements"]["gpu_clearance_mm"], -150);

    db.close().await
}

#[tokio::test]
async fn el_cooler_alto_y_el_socket_incompatible_se_marcan() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][4]["component_id"] = json!(seed.cooler_estrecho);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(result(&report, 6, "cooler_clearance")["severity"], "error");
    assert_eq!(result(&report, 7, "cooler_socket")["severity"], "error");

    db.close().await
}

#[tokio::test]
async fn la_fuente_debil_no_alcanza_el_consumo() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][5]["component_id"] = json!(seed.psu_debil);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(result(&report, 8, "psu_power")["severity"], "error");

    db.close().await
}

#[tokio::test]
async fn el_numero_de_unidades_no_supera_las_ranuras() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][7]["quantity"] = json!(3);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(result(&report, 10, "m2_slots")["severity"], "error");

    db.close().await
}

#[tokio::test]
async fn sin_gpu_y_sin_graficos_integrados_no_hay_imagen() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"]
        .as_array_mut()
        .ok_or("components debe ser una lista")?
        .retain(|line| line["category"] != "gpu");
    request["components"][1]["component_id"] = json!(seed.cpu_sin_graficos);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompatible");
    assert_eq!(
        result(&report, 11, "integrated_graphics")["severity"],
        "error"
    );

    db.close().await
}

#[tokio::test]
async fn sin_gpu_con_graficos_integrados_es_compatible() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"]
        .as_array_mut()
        .ok_or("components debe ser una lista")?
        .retain(|line| line["category"] != "gpu");

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "compatible");
    assert_eq!(
        result(&report, 11, "integrated_graphics")["severity"],
        "informacion"
    );

    db.close().await
}

#[tokio::test]
async fn un_dato_faltante_es_no_verificable_y_no_compatible() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"][6]["component_id"] = json!(seed.case_sin_max_gpu);

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompleta");
    let length = result(&report, 5, "gpu_length");
    assert_eq!(length["severity"], "no_verificable");
    assert!(
        length["missing_data"]
            .as_array()
            .is_some_and(|missing| !missing.is_empty())
    );
    assert!(report["measurements"]["gpu_clearance_mm"].is_null());

    db.close().await
}

#[tokio::test]
async fn una_configuracion_parcial_es_incompleta() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let request = json!({
        "components": [
            {"category": "motherboard", "component_id": seed.motherboard},
            {"category": "cpu", "component_id": seed.cpu}
        ]
    });

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompleta");

    db.close().await
}

#[tokio::test]
async fn una_pieza_desconocida_responde_400() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone())?;

    let request = json!({
        "components": [{"category": "cpu", "component_id": 999_999}]
    });
    let (status, body) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "unknown_component");

    db.close().await
}

#[tokio::test]
async fn una_categoria_que_no_coincide_responde_400() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let request = json!({
        "components": [{"category": "gpu", "component_id": seed.cpu}]
    });
    let (status, body) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "component_category_mismatch");

    db.close().await
}

#[tokio::test]
async fn el_enlace_guardado_se_valida_igual_que_en_vivo() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, created) = post(&app, "/configurations", &build(&seed)).await?;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    let public_id = created["public_id"]
        .as_str()
        .ok_or("la respuesta debe incluir public_id")?;

    let (status, report) = get(&app, &format!("/configurations/{public_id}/compatibility")).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "compatible");

    let (status, body) = get(&app, "/configurations/no-es-uuid/compatibility").await?;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "invalid_public_id");

    let (status, body) = get(
        &app,
        "/configurations/00000000-0000-0000-0000-000000000000/compatibility",
    )
    .await?;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    assert_eq!(body["code"], "not_found");

    db.close().await
}

#[tokio::test]
async fn el_consumo_completo_recomienda_la_fuente_y_es_reproducible() -> Result<(), Box<dyn Error>>
{
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, report) = post(&app, "/compatibility", &build(&seed)).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    let power = &report["consumption"];
    assert_eq!(power["status"], "completo");
    assert_eq!(power["base_w"], 415);
    assert_eq!(power["uncertainty_margin_percent"], 0);
    assert_eq!(power["safety_margin_percent"], 20);
    assert_eq!(power["suggested_margin_percent"], 50);
    assert_eq!(power["minimum_w"], 500);
    assert_eq!(power["suggested_w"], 650);
    assert_eq!(power["estimated"], false);
    assert!(power["missing"].as_array().is_some_and(Vec::is_empty));

    let (_, again) = post(&app, "/compatibility", &build(&seed)).await?;
    assert_eq!(
        again["consumption"], report["consumption"],
        "el mismo catálogo y la misma configuración deben dar el mismo consumo"
    );

    db.close().await
}

#[tokio::test]
async fn una_pieza_sin_consumo_usa_la_mediana_y_marca_estimado() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    // El CPU elegido pierde su TDP; el otro CPU deja una mediana real de 125 W.
    sqlx::query("UPDATE cpu_specs SET tdp_w = NULL WHERE component_id = $1")
        .bind(seed.cpu)
        .execute(&db.pool)
        .await?;

    let (status, report) = post(&app, "/compatibility", &build(&seed)).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    let power = &report["consumption"];
    assert_eq!(power["status"], "incompleto");
    assert_eq!(power["base_w"], 420);
    assert_eq!(power["uncertainty_margin_percent"], 10);
    assert_eq!(power["minimum_w"], 600);
    assert_eq!(power["suggested_w"], 700);
    assert_eq!(power["estimated"], true);
    let missing = &power["missing"][0];
    assert_eq!(missing["component_id"], seed.cpu);
    assert_eq!(missing["estimated_w"], 125);

    db.close().await
}

#[tokio::test]
async fn sin_gpu_el_consumo_es_cero_y_el_estado_del_validador_no_cambia()
-> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let mut request = build(&seed);
    request["components"]
        .as_array_mut()
        .ok_or("components debe ser una lista")?
        .retain(|line| line["category"] != "gpu");

    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(
        report["status"], "compatible",
        "2.5 no cambia el estado global del validador por la GPU opcional"
    );
    let power = &report["consumption"];
    assert_eq!(power["status"], "incompleto");
    assert_eq!(power["base_w"], 215);
    assert_eq!(power["minimum_w"], 300);
    assert_eq!(power["suggested_w"], 350);
    assert_eq!(power["estimated"], true);
    assert!(
        power["notes"].as_array().is_some_and(|notes| notes
            .iter()
            .any(|note| note.as_str().is_some_and(|note| note.contains("GPU")))),
        "debe avisar que no hay GPU: {power}"
    );

    db.close().await
}

#[tokio::test]
async fn sin_mediana_el_consumo_es_no_verificable() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    // Ningún CPU declara TDP: no hay mediana de la que partir.
    sqlx::query("UPDATE cpu_specs SET tdp_w = NULL")
        .execute(&db.pool)
        .await?;

    let (status, report) = post(&app, "/compatibility", &build(&seed)).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    let power = &report["consumption"];
    assert_eq!(power["status"], "no_verificable");
    assert!(power["base_w"].is_null());
    assert!(power["minimum_w"].is_null());
    assert!(power["suggested_w"].is_null());
    assert_eq!(power["estimated"], true);
    assert!(power["missing"][0]["estimated_w"].is_null());

    db.close().await
}

#[tokio::test]
async fn el_consumo_parcial_redondea_a_multiplos_de_cincuenta() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let request = json!({
        "components": [{"category": "cpu", "component_id": seed.cpu_sin_graficos}]
    });
    let (status, report) = post(&app, "/compatibility", &request).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    let power = &report["consumption"];
    assert_eq!(power["status"], "incompleto");
    assert_eq!(power["base_w"], 125);
    assert_eq!(power["minimum_w"], 150, "125 W × 1,20 = 150 W exactos");
    assert_eq!(
        power["suggested_w"], 200,
        "125 W × 1,50 = 187,5 W sube a 200 W"
    );

    db.close().await
}

#[tokio::test]
async fn una_configuracion_vacia_es_incompleta() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone())?;

    let (status, report) = post(&app, "/compatibility", &json!({"components": []})).await?;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["status"], "incompleta");
    assert!(report["results"].as_array().is_some_and(Vec::is_empty));

    db.close().await
}
