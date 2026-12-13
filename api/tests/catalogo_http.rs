//! Pruebas HTTP del catálogo (spec 2.2) con PostgreSQL real.
//!
//! Cada prueba crea un esquema temporal dentro de la base indicada por
//! `TEST_DATABASE_URL`. Nunca se usa `DATABASE_URL`: la base de desarrollo no
//! se toca. Sin `TEST_DATABASE_URL` las pruebas se omiten, salvo en CI o con
//! `REQUIRE_TEST_DATABASE`, donde la falta de base falla.

use std::{
    error::Error,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant},
};

use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Method, Request, StatusCode},
};
use pc_builder_api::{Config, MIGRATOR, app_with};
use serde_json::Value;
use sqlx::{Connection, PgConnection, PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 42000);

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
            "cat_22_{}_{}",
            std::process::id(),
            NEXT_SCHEMA.fetch_add(1, Ordering::SeqCst)
        );
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA \"{schema}\"")))
            .execute(&mut admin)
            .await?;

        let schema_for_pool = schema.clone();
        let pool = PgPoolOptions::new()
            .max_connections(4)
            .acquire_timeout(Duration::from_secs(5))
            .after_connect(move |connection, _metadata| {
                let schema = schema_for_pool.clone();
                Box::pin(async move {
                    sqlx::query(sqlx::AssertSqlSafe(format!(
                        "SET search_path TO \"{schema}\""
                    )))
                    .execute(connection)
                    .await?;
                    Ok(())
                })
            })
            .connect(&url)
            .await?;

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
            panic!("falta TEST_DATABASE_URL: las pruebas del catálogo no se omiten en CI")
        }
        _ => {
            eprintln!("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL del catálogo");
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

async fn get(app: &Router, uri: &str) -> Result<(StatusCode, Value), Box<dyn Error>> {
    let response = app.clone().oneshot(request(Method::GET, uri)?).await?;
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1 << 20).await?;
    Ok((status, serde_json::from_slice(&bytes)?))
}

fn text_list(value: &Value) -> Vec<&str> {
    value
        .as_array()
        .map(|items| items.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

fn integer_list(value: &Value) -> Vec<i64> {
    value
        .as_array()
        .map(|items| items.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default()
}

fn campos_clave(item: &Value) -> Vec<&str> {
    item["key_specs"]
        .as_array()
        .map(|specs| {
            specs
                .iter()
                .filter_map(|spec| spec["field"].as_str())
                .collect()
        })
        .unwrap_or_default()
}

fn valor_clave<'a>(item: &'a Value, field: &str) -> Option<&'a Value> {
    item["key_specs"]
        .as_array()?
        .iter()
        .find(|spec| spec["field"] == field)
        .map(|spec| &spec["value"])
}

fn nombres(body: &Value) -> Vec<&str> {
    body["items"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item["name"].as_str())
                .collect()
        })
        .unwrap_or_default()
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
    source: i64,
    cpu_am5: i64,
    cpu_intel: i64,
    mb_lga: i64,
    gpu: i64,
    psu: i64,
    case: i64,
}

async fn seed(pool: &PgPool) -> Result<Seed, Box<dyn Error>> {
    let source = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (code, name, source_url, license) \
         VALUES ('pruebas', 'Pruebas', 'https://example.test', 'CC0') RETURNING id",
    )
    .fetch_one(pool)
    .await?;

    let cpu_am5 = insert_component(
        pool,
        source,
        NewComponent {
            category: "cpu",
            brand: "AMD",
            name: "Ryzen 7 9800X3D",
            price: Some(499.99),
            model_key: Some("cpu_amd"),
            record: "cpu-1",
        },
    )
    .await?;
    let cpu_intel = insert_component(
        pool,
        source,
        NewComponent {
            category: "cpu",
            brand: "Intel",
            name: "Core i5-14600K",
            price: Some(299.00),
            model_key: None,
            record: "cpu-2",
        },
    )
    .await?;
    let cpu_budget = insert_component(
        pool,
        source,
        NewComponent {
            category: "cpu",
            brand: "AMD",
            name: "Ryzen 5 5600",
            price: None,
            model_key: Some("cpu_amd"),
            record: "cpu-3",
        },
    )
    .await?;
    insert_component(
        pool,
        source,
        NewComponent {
            category: "cpu",
            brand: "AMD",
            name: "Ryzen 3 3100",
            price: Some(99.50),
            model_key: Some("cpu_amd"),
            record: "cpu-4",
        },
    )
    .await?;

    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'am5', 120, 'true')",
    )
    .bind(cpu_am5)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'lga1700', NULL, 'false')",
    )
    .bind(cpu_intel)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics) \
         VALUES ($1, 'am4', 65, NULL)",
    )
    .bind(cpu_budget)
    .execute(pool)
    .await?;

    let mb_am5 = insert_component(
        pool,
        source,
        NewComponent {
            category: "motherboard",
            brand: "ASUS",
            name: "ROG Strix B650",
            price: Some(199.99),
            model_key: Some("mobo_asus"),
            record: "mb-1",
        },
    )
    .await?;
    let mb_lga = insert_component(
        pool,
        source,
        NewComponent {
            category: "motherboard",
            brand: "MSI",
            name: "PRO Z790",
            price: Some(159.00),
            model_key: Some("mobo_msi"),
            record: "mb-2",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO motherboard_specs \
         (component_id, socket, memory_type, form_factor, memory_slots, max_memory_gb, m2_slots, sata_ports) \
         VALUES ($1, 'am5', 'ddr5', 'atx', 4, 128, 2, 4)",
    )
    .bind(mb_am5)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO motherboard_specs (component_id, socket, memory_type) \
         VALUES ($1, 'lga1700', 'ddr5')",
    )
    .bind(mb_lga)
    .execute(pool)
    .await?;

    let memory_ddr5 = insert_component(
        pool,
        source,
        NewComponent {
            category: "memory",
            brand: "Corsair",
            name: "Vengeance DDR5 32GB",
            price: Some(109.99),
            model_key: Some("ram_rgb"),
            record: "mem-1",
        },
    )
    .await?;
    let memory_ddr4 = insert_component(
        pool,
        source,
        NewComponent {
            category: "memory",
            brand: "Kingston",
            name: "Fury DDR4 16GB",
            price: Some(45.00),
            model_key: Some("ram_norgb"),
            record: "mem-2",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO memory_specs \
         (component_id, memory_type, module_count, capacity_gb, speed_mhz, lighting) \
         VALUES ($1, 'ddr5', 2, 32, 6000, TRUE)",
    )
    .bind(memory_ddr5)
    .execute(pool)
    .await?;
    sqlx::query(
        "INSERT INTO memory_specs \
         (component_id, memory_type, module_count, capacity_gb, speed_mhz, lighting) \
         VALUES ($1, 'ddr4', 2, 16, 3200, FALSE)",
    )
    .bind(memory_ddr4)
    .execute(pool)
    .await?;

    let gpu = insert_component(
        pool,
        source,
        NewComponent {
            category: "gpu",
            brand: "ASUS",
            name: "GeForce RTX 4070",
            price: Some(599.00),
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
    for (connector, quantity) in [("16pin_pcie", 1_i16), ("8pin_pcie", 2_i16)] {
        sqlx::query(
            "INSERT INTO component_power_connectors (component_id, connector_type, quantity) \
             VALUES ($1, $2, $3)",
        )
        .bind(gpu)
        .bind(connector)
        .bind(quantity)
        .execute(pool)
        .await?;
    }

    let psu = insert_component(
        pool,
        source,
        NewComponent {
            category: "psu",
            brand: "Corsair",
            name: "RM750",
            price: Some(99.99),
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
            price: Some(89.99),
            model_key: Some("case_midtower"),
            record: "case-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO case_specs \
         (component_id, supported_motherboard_form_factors, max_gpu_length_mm, \
          max_cooler_height_mm, supported_radiators_mm) \
         VALUES ($1, ARRAY['atx', 'micro_atx'], 400, 170, ARRAY[240, 360])",
    )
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
            price: Some(109.99),
            model_key: Some("cooler_air"),
            record: "cooler-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO cooler_specs \
         (component_id, cooler_type, air_height_mm, radiator_size_mm, supported_sockets) \
         VALUES ($1, 'air', 165, NULL, ARRAY['am5', 'lga1700'])",
    )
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
            price: Some(129.99),
            model_key: Some("ssd_m2_nvme"),
            record: "storage-1",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO storage_specs (component_id, interface, form_factor) \
         VALUES ($1, 'nvme', 'm2')",
    )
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
            price: Some(59.99),
            model_key: Some("ssd_sata_25"),
            record: "storage-2",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO storage_specs (component_id, interface, form_factor) \
         VALUES ($1, 'sata', '2.5')",
    )
    .bind(storage_sata)
    .execute(pool)
    .await?;

    Ok(Seed {
        source,
        cpu_am5,
        cpu_intel,
        mb_lga,
        gpu,
        psu,
        case,
    })
}

async fn seed_generated_cpus(pool: &PgPool, source: i64) -> Result<(), Box<dyn Error>> {
    sqlx::query(
        "INSERT INTO components \
         (category, brand, name, reference_price, model_key, source_id, source_record_id) \
         SELECT 'cpu', 'AMD', 'CPU generada ' || n, 100 + (n % 500), NULL, $1, 'generada-' || n \
         FROM generate_series(1, 5000) AS n",
    )
    .bind(source)
    .execute(pool)
    .await?;
    Ok(())
}

#[tokio::test]
async fn el_listado_filtra_por_categoria_y_pagina_con_total() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, body) = get(&app, "/components?category=cpu&page_size=2&page=1").await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 4);
    assert_eq!(body["page"], 1);
    assert_eq!(body["page_size"], 2);
    assert_eq!(body["items"].as_array().map(Vec::len), Some(2));
    assert_eq!(
        nombres(&body),
        vec!["Core i5-14600K", "Ryzen 3 3100"],
        "la primera página no puede dejar piezas con precio para después de una sin precio"
    );
    assert_eq!(body["items"][0]["category"], "cpu");
    assert!(body["items"][0]["model_key"].is_null());

    let (status, body) = get(&app, "/components?category=cpu&page_size=2&page=2").await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 4);
    assert_eq!(
        nombres(&body),
        vec!["Ryzen 7 9800X3D", "Ryzen 5 5600"],
        "la pieza sin precio queda al final, aunque su nombre ordene antes"
    );
    assert!(
        body["items"][1]["reference_price"].is_null(),
        "la pieza sin precio conserva el null de la fuente"
    );

    let (status, body) = get(&app, "/components?category=cpu&page_size=2&page=3").await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 4);
    assert_eq!(body["items"].as_array().map(Vec::len), Some(0));

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_listado_expone_especificaciones_clave_por_categoria() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(&app, "/components?category=cpu&page_size=100").await?;
    let Some(cpu) = body["items"]
        .as_array()
        .and_then(|items| items.iter().find(|item| item["name"] == "Ryzen 7 9800X3D"))
    else {
        return Err("falta la CPU de prueba en el listado".into());
    };
    assert_eq!(
        campos_clave(cpu),
        vec!["socket", "tdp_w", "integrated_graphics"]
    );
    assert_eq!(
        valor_clave(cpu, "socket").and_then(Value::as_str),
        Some("am5")
    );
    assert_eq!(valor_clave(cpu, "tdp_w").and_then(Value::as_i64), Some(120));

    let Some(cpu_sin_tdp) = body["items"]
        .as_array()
        .and_then(|items| items.iter().find(|item| item["name"] == "Core i5-14600K"))
    else {
        return Err("falta la CPU sin consumo en el listado".into());
    };
    assert_eq!(
        campos_clave(cpu_sin_tdp),
        vec!["socket", "integrated_graphics"],
        "un dato nulo no puede aparecer como especificación clave"
    );

    let (_, body) = get(&app, "/components?category=motherboard").await?;
    let Some(motherboard) = body["items"]
        .as_array()
        .and_then(|items| items.iter().find(|item| item["name"] == "ROG Strix B650"))
    else {
        return Err("falta la placa de prueba en el listado".into());
    };
    assert_eq!(motherboard["key_specs"].as_array().map(Vec::len), Some(4));
    assert_eq!(
        campos_clave(motherboard),
        vec!["socket", "memory_type", "form_factor", "memory_slots"]
    );

    let (_, body) = get(&app, "/components?category=memory").await?;
    assert_eq!(
        campos_clave(&body["items"][1]),
        vec!["memory_type", "capacity_gb", "speed_mhz", "module_count"]
    );
    assert_eq!(
        valor_clave(&body["items"][1], "capacity_gb").and_then(Value::as_i64),
        Some(32)
    );

    let (_, body) = get(&app, "/components?category=gpu").await?;
    assert_eq!(
        campos_clave(&body["items"][0]),
        vec!["chip_manufacturer", "length_mm", "power_consumption_w"]
    );

    let (_, body) = get(&app, "/components?category=case").await?;
    assert_eq!(
        campos_clave(&body["items"][0]),
        vec![
            "supported_motherboard_form_factors",
            "max_gpu_length_mm",
            "max_cooler_height_mm",
            "supported_radiators_mm"
        ]
    );
    assert_eq!(
        valor_clave(&body["items"][0], "supported_radiators_mm")
            .map(integer_list)
            .unwrap_or_default(),
        vec![240, 360]
    );

    let (_, body) = get(&app, "/components?category=psu").await?;
    assert_eq!(
        campos_clave(&body["items"][0]),
        vec!["wattage_w", "efficiency_certification"]
    );

    let (_, body) = get(&app, "/components?category=cooler").await?;
    assert_eq!(
        campos_clave(&body["items"][0]),
        vec!["cooler_type", "air_height_mm", "supported_sockets"]
    );

    let (_, body) = get(&app, "/components?category=storage").await?;
    assert_eq!(
        campos_clave(&body["items"][0]),
        vec!["interface", "form_factor"]
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_listado_busca_por_texto_y_filtra_especificaciones() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(&app, "/components?category=cpu&q=RyZeN").await?;
    assert_eq!(body["total"], 3);

    let (_, body) = get(&app, "/components?category=cpu&q=intel").await?;
    assert_eq!(body["total"], 1);
    assert_eq!(body["items"][0]["name"], "Core i5-14600K");

    let (_, body) = get(&app, "/components?category=cpu&brand=amd").await?;
    assert_eq!(body["total"], 3);

    let (_, body) = get(&app, "/components?category=cpu&socket=AM5").await?;
    assert_eq!(body["total"], 1);
    assert_eq!(body["items"][0]["name"], "Ryzen 7 9800X3D");

    let (_, body) = get(&app, "/components?category=memory&memory_type=DDR5").await?;
    assert_eq!(body["total"], 1);
    assert_eq!(body["items"][0]["name"], "Vengeance DDR5 32GB");

    let (status, body) = get(&app, "/components?category=memory&socket=am5").await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "invalid_filter");

    let (status, body) = get(&app, "/components?category=cpu&compatible=true").await?;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "el filtro de compatibilidad no puede aceptarse sin el validador 2.4"
    );
    assert_eq!(body["code"], "filter_not_available");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_precio_filtra_y_ordena_sin_inventar_ceros() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(
        &app,
        "/components?category=motherboard&min_price=150&max_price=180",
    )
    .await?;
    assert_eq!(body["total"], 1);
    assert_eq!(body["items"][0]["name"], "PRO Z790");

    let (_, body) = get(&app, "/components?category=cpu&min_price=100").await?;
    assert_eq!(
        body["total"], 2,
        "las piezas sin precio no pueden entrar en un rango"
    );

    let (_, body) = get(&app, "/components?category=cpu&sort=price&order=asc").await?;
    assert_eq!(
        nombres(&body),
        vec![
            "Ryzen 3 3100",
            "Core i5-14600K",
            "Ryzen 7 9800X3D",
            "Ryzen 5 5600"
        ],
        "el precio nulo va al final y el resto de menor a mayor"
    );
    assert!(body["items"][3]["reference_price"].is_null());

    let (_, body) = get(&app, "/components?category=cpu&sort=price&order=desc").await?;
    assert_eq!(
        nombres(&body),
        vec![
            "Ryzen 7 9800X3D",
            "Core i5-14600K",
            "Ryzen 3 3100",
            "Ryzen 5 5600"
        ],
        "el precio nulo va al final también de mayor a menor"
    );
    assert!(body["items"][3]["reference_price"].is_null());

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_orden_por_nombre_deja_las_piezas_sin_precio_al_final() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=asc&page_size=100",
    )
    .await?;
    assert_eq!(
        nombres(&body),
        vec![
            "Core i5-14600K",
            "Ryzen 3 3100",
            "Ryzen 7 9800X3D",
            "Ryzen 5 5600"
        ],
        "las piezas con precio van primero aunque el nombre siguiente no ordene"
    );
    assert!(
        body["items"][3]["reference_price"].is_null(),
        "la ausencia de precio se conserva como null"
    );

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=desc&page_size=100",
    )
    .await?;
    assert_eq!(
        nombres(&body),
        vec![
            "Ryzen 7 9800X3D",
            "Ryzen 3 3100",
            "Core i5-14600K",
            "Ryzen 5 5600"
        ],
        "el orden descendente no puede subir al frente una pieza sin precio"
    );
    assert!(body["items"][3]["reference_price"].is_null());

    let (_, body) = get(
        &app,
        "/components?category=cpu&q=ryzen&sort=name&order=asc&page_size=100",
    )
    .await?;
    assert_eq!(
        nombres(&body),
        vec!["Ryzen 3 3100", "Ryzen 7 9800X3D", "Ryzen 5 5600"],
        "la búsqueda mantiene las piezas sin precio al final"
    );
    assert!(body["items"][2]["reference_price"].is_null());

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn la_paginacion_por_nombre_no_mezcla_piezas_sin_precio() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=asc&page_size=2&page=1",
    )
    .await?;
    assert_eq!(nombres(&body), vec!["Core i5-14600K", "Ryzen 3 3100"]);
    assert_eq!(
        body["items"][0]["completeness"],
        serde_json::json!({"present": 3, "total": 5})
    );

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=asc&page_size=2&page=2",
    )
    .await?;
    assert_eq!(nombres(&body), vec!["Ryzen 7 9800X3D", "Ryzen 5 5600"]);
    assert!(
        body["items"][1]["reference_price"].is_null(),
        "la pieza sin precio aparece solo al final de la última página con resultados"
    );

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=asc&page_size=2&page=3",
    )
    .await?;
    assert_eq!(body["items"].as_array().map(Vec::len), Some(0));

    for (pagina, esperado) in [
        (1, "Ryzen 7 9800X3D"),
        (2, "Ryzen 3 3100"),
        (3, "Core i5-14600K"),
    ] {
        let (_, body) = get(
            &app,
            &format!("/components?category=cpu&sort=name&order=desc&page_size=1&page={pagina}"),
        )
        .await?;
        assert_eq!(nombres(&body), vec![esperado]);
    }

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=desc&page_size=1&page=4",
    )
    .await?;
    assert_eq!(
        nombres(&body),
        vec!["Ryzen 5 5600"],
        "la pieza sin precio queda en la última página, también en descendente"
    );
    assert!(body["items"][0]["reference_price"].is_null());

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_precio_cero_cuenta_como_precio_y_no_como_ausencia() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    insert_component(
        &db.pool,
        seed.source,
        NewComponent {
            category: "cpu",
            brand: "AMD",
            name: "Athlon 0",
            price: Some(0.0),
            model_key: Some("cpu_amd"),
            record: "cpu-0",
        },
    )
    .await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=price&order=asc&page_size=100",
    )
    .await?;
    assert_eq!(
        nombres(&body),
        vec![
            "Athlon 0",
            "Ryzen 3 3100",
            "Core i5-14600K",
            "Ryzen 7 9800X3D",
            "Ryzen 5 5600"
        ],
        "el precio 0 es un precio válido y va antes que la ausencia"
    );
    assert_eq!(body["items"][0]["reference_price"], 0.0);
    assert!(body["items"][4]["reference_price"].is_null());

    let (_, body) = get(
        &app,
        "/components?category=cpu&sort=name&order=asc&page_size=100",
    )
    .await?;
    assert_eq!(
        nombres(&body),
        vec![
            "Athlon 0",
            "Core i5-14600K",
            "Ryzen 3 3100",
            "Ryzen 7 9800X3D",
            "Ryzen 5 5600"
        ],
        "el precio 0 no se confunde con null al ordenar por nombre"
    );
    assert_eq!(body["items"][0]["reference_price"], 0.0);
    assert!(body["items"][4]["reference_price"].is_null());

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_detalle_muestra_especificaciones_modelo_y_faltantes() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (status, body) = get(&app, &format!("/components/{}", seed.cpu_intel)).await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["specs"]["socket"], "lga1700");
    assert!(body["specs"]["tdp_w"].is_null());
    assert!(body["model_key"].is_null());
    assert_eq!(body["reference_price"], 299.0);
    assert_eq!(
        body["completeness"],
        serde_json::json!({"present": 3, "total": 5})
    );
    let missing = text_list(&body["missing_fields"]);
    assert!(missing.contains(&"model_key"));
    assert!(missing.contains(&"tdp_w"));
    assert!(!missing.contains(&"socket"));
    assert!(!missing.contains(&"reference_price"));

    let (_, body) = get(&app, &format!("/components/{}", seed.cpu_am5)).await?;
    assert_eq!(body["specs"]["tdp_w"], 120);
    assert_eq!(body["model_key"], "cpu_amd");

    let (_, body) = get(&app, &format!("/components/{}", seed.mb_lga)).await?;
    let missing = text_list(&body["missing_fields"]);
    for field in [
        "form_factor",
        "memory_slots",
        "max_memory_gb",
        "m2_slots",
        "sata_ports",
    ] {
        assert!(missing.contains(&field), "debe faltar {field}");
    }
    assert!(!missing.contains(&"socket"));

    let (_, body) = get(&app, &format!("/components/{}", seed.gpu)).await?;
    assert_eq!(body["specs"]["chip_manufacturer"], "nvidia");
    assert_eq!(body["specs"]["length_mm"], 300);
    assert_eq!(body["power_connectors"].as_array().map(Vec::len), Some(2));
    assert_eq!(body["power_connectors"][0]["connector_type"], "16pin_pcie");
    assert_eq!(body["power_connectors"][0]["quantity"], 1);

    let (_, body) = get(&app, &format!("/components/{}", seed.case)).await?;
    assert_eq!(
        text_list(&body["specs"]["supported_motherboard_form_factors"]),
        vec!["atx", "micro_atx"]
    );
    assert_eq!(
        integer_list(&body["specs"]["supported_radiators_mm"]),
        vec![240, 360]
    );
    assert_eq!(body["specs"]["max_cooler_height_mm"], 170);

    let (status, body) = get(&app, "/components/999999").await?;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["code"], "not_found");

    let (status, body) = get(&app, "/components/cero").await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["code"], "invalid_id");

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_detalle_marca_los_conectores_desconocidos_como_faltantes() -> Result<(), Box<dyn Error>>
{
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    let app = router(db.pool.clone())?;

    let (_, body) = get(&app, &format!("/components/{}", seed.psu)).await?;
    assert!(
        text_list(&body["missing_fields"]).contains(&"power_connectors"),
        "una fuente sin filas de conectores no declara ninguno; falta el dato, no es compatible"
    );

    let gpu = insert_component(
        &db.pool,
        seed.source,
        NewComponent {
            category: "gpu",
            brand: "MSI",
            name: "GeForce RTX 4060",
            price: Some(299.00),
            model_key: Some("gpu_nvidia"),
            record: "gpu-2",
        },
    )
    .await?;
    sqlx::query(
        "INSERT INTO gpu_specs (component_id, chip_manufacturer, length_mm, power_consumption_w) \
         VALUES ($1, 'nvidia', 200, 115)",
    )
    .bind(gpu)
    .execute(&db.pool)
    .await?;
    let (_, body) = get(&app, &format!("/components/{gpu}")).await?;
    assert!(
        text_list(&body["missing_fields"]).contains(&"power_connectors"),
        "una GPU sin filas de conectores no declara ninguno; falta el dato"
    );

    let (_, body) = get(&app, &format!("/components/{}", seed.gpu)).await?;
    assert!(
        !text_list(&body["missing_fields"]).contains(&"power_connectors"),
        "una GPU con conectores declarados no los marca faltantes"
    );

    let (_, body) = get(&app, &format!("/components/{}", seed.case)).await?;
    assert!(
        !text_list(&body["missing_fields"]).contains(&"power_connectors"),
        "el resto de categorías no declara conectores de energía"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn el_contrato_publica_el_catalogo() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone())?;

    let (status, body) = get(&app, "/api-docs/openapi.json").await?;
    assert_eq!(status, StatusCode::OK);
    assert!(body["paths"]["/components"]["get"].is_object());
    assert!(body["paths"]["/components/{id}"]["get"].is_object());
    assert!(
        body["components"]["schemas"]["ComponentDetail"].is_object(),
        "el detalle debe estar tipado en el contrato"
    );
    assert!(
        body["components"]["schemas"]["ComponentSummary"]["properties"]["key_specs"].is_object()
    );
    assert!(body["components"]["schemas"]["KeySpec"].is_object());
    assert!(body["components"]["schemas"]["KeySpecValue"].is_object());
    assert!(body["components"]["schemas"]["CpuSpecs"].is_object());
    assert!(
        body["paths"]["/components"]["get"]["parameters"]
            .as_array()
            .is_some_and(|parameters| parameters
                .iter()
                .any(|parameter| parameter["name"] == "category" && parameter["required"] == true)),
        "la categoría debe figurar como obligatoria"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn la_busqueda_comun_responde_en_menos_de_300_ms() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let seed = seed(&db.pool).await?;
    seed_generated_cpus(&db.pool, seed.source).await?;
    let app = router(db.pool.clone())?;

    let uri = "/components?category=cpu&q=Ryzen&page_size=20";
    let (status, body) = get(&app, uri).await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 3);

    let mut worst = Duration::ZERO;
    for _ in 0..5 {
        let started = Instant::now();
        let response = app.clone().oneshot(request(Method::GET, uri)?).await?;
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = to_bytes(response.into_body(), 1 << 20).await?;
        worst = worst.max(started.elapsed());
        let parsed: Value = serde_json::from_slice(&bytes)?;
        assert_eq!(parsed["total"], 3);
        assert_eq!(parsed["items"].as_array().map(Vec::len), Some(3));
    }

    eprintln!(
        "búsqueda común del catálogo con {} piezas: peor tiempo {:?}",
        5004, worst
    );
    assert!(
        worst < Duration::from_millis(300),
        "la búsqueda común debe responder en menos de 300 ms: {worst:?}"
    );

    db.close().await?;
    Ok(())
}
