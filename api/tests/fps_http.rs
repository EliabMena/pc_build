//! Pruebas HTTP del simulador de FPS (spec 2.7) con PostgreSQL real.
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

const PEER: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)), 45000);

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
            "fps_27_{}_{}",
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
            panic!("falta TEST_DATABASE_URL: las pruebas del simulador de FPS no se omiten en CI")
        }
        _ => {
            eprintln!("sin TEST_DATABASE_URL: se omiten las pruebas PostgreSQL del simulador");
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

/// Inserta una pieza con el identificador del artefacto del spec 2.6.
async fn insert_component(
    pool: &PgPool,
    source: i64,
    id: i64,
    category: &str,
    name: &str,
    record: &str,
) -> Result<(), Box<dyn Error>> {
    sqlx::query(
        "INSERT INTO components \
         (id, category, brand, name, source_id, source_record_id) \
         OVERRIDING SYSTEM VALUE VALUES ($1, $2, 'Marca', $3, $4, $5)",
    )
    .bind(id)
    .bind(category)
    .bind(name)
    .bind(source)
    .bind(record)
    .execute(pool)
    .await?;
    Ok(())
}

async fn seed(pool: &PgPool) -> Result<i64, Box<dyn Error>> {
    let source = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (code, name, source_url, license) \
         VALUES ('pruebas', 'Pruebas', 'https://example.test', 'CC0') RETURNING id",
    )
    .fetch_one(pool)
    .await?;

    insert_component(pool, source, 19941, "gpu", "Radeon RX 9060 XT", "gpu-1").await?;
    insert_component(pool, source, 3, "cpu", "AMD Ryzen 5 7600X", "cpu-1").await?;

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

    Ok(source)
}

fn body(games: Value) -> Value {
    json!({
        "components": [
            {"category": "cpu", "component_id": 3},
            {"category": "gpu", "component_id": 19941}
        ],
        "games": games,
        "resolution": "1080p",
        "quality": "medium"
    })
}

#[tokio::test]
async fn lista_juegos_reales_ordenados_sin_requerir_modelo() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    sqlx::query("INSERT INTO games (name) VALUES ('Zelda'), ('Apex Legends'), ('Cyberpunk 2077')")
        .execute(&db.pool)
        .await?;
    let app = router(db.pool.clone(), None)?;

    let (status, response) = get(&app, "/fps/games").await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    assert_eq!(
        response,
        json!({"games": ["Apex Legends", "Cyberpunk 2077", "Zelda"]})
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn lista_juegos_vacia_sin_datos_inventados() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), None)?;
    let (status, response) = get(&app, "/fps/games").await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    assert_eq!(response, json!({"games": []}));
    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn directo_y_modelo_respetan_rango_confianza_y_etiqueta() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/fps/simulations",
        &body(json!(["Apex Legends", "Cyberpunk 2077"])),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    assert_eq!(response["resolution"], "1920x1080");
    assert_eq!(response["quality"], "medium");
    assert_eq!(response["missing"].as_array().map(Vec::len), Some(0));

    let results = response["results"]
        .as_array()
        .ok_or("faltan resultados por juego")?;
    assert_eq!(results.len(), 2);

    let direct = &results[0];
    assert_eq!(direct["game"], "Apex Legends");
    assert_eq!(direct["status"], "ok");
    assert_eq!(direct["origin"], "direct");
    assert_eq!(direct["confidence"], "alta");
    assert_eq!(direct["label"], "Estimado");
    assert_eq!(direct["classification"], "fluido");
    assert_eq!(direct["fps"]["min"], 90.0);
    assert_eq!(direct["fps"]["point"], 100.0);
    assert_eq!(direct["fps"]["max"], 110.0);

    let estimated = &results[1];
    assert_eq!(estimated["game"], "Cyberpunk 2077");
    assert_eq!(estimated["status"], "ok");
    assert_eq!(estimated["origin"], "estimated");
    assert_eq!(estimated["label"], "Estimado");
    assert!(
        estimated["fps"]["min"].as_f64() < estimated["fps"]["point"].as_f64(),
        "el rango debe rodear al punto: {estimated}"
    );
    assert!(
        estimated["fps"]["point"].as_f64() < estimated["fps"]["max"].as_f64(),
        "el rango debe rodear al punto: {estimated}"
    );

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn la_configuracion_incompleta_dice_que_falta() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, response) = post(
        &app,
        "/fps/simulations",
        &json!({
            "components": [{"category": "gpu", "component_id": 19941}],
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    assert_eq!(response["missing"], json!(["cpu"]));
    assert!(
        response["results"][0]["message"]
            .as_str()
            .is_some_and(|message| message.contains("CPU")),
        "el mensaje debe decir qué falta: {response}"
    );

    let (status, response) = post(
        &app,
        "/fps/simulations",
        &json!({
            "components": [{"category": "cpu", "component_id": 3}],
            "games": ["Apex Legends"],
            "resolution": "1080p",
            "quality": "medium"
        }),
    )
    .await?;
    assert_eq!(status, StatusCode::OK, "{response}");
    assert_eq!(response["missing"], json!(["gpu"]));
    assert_eq!(response["results"][0]["status"], "insufficient");
    assert!(response["results"][0]["fps"].is_null());
    assert!(response["results"][0]["label"].is_null());

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn sin_modelo_no_inventa_fps() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), None)?;

    let (status, response) = post(&app, "/fps/simulations", &body(json!(["Apex Legends"]))).await?;

    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response["code"], "fps_model_unavailable");
    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn rechaza_resolucion_calidad_y_piezas_invalidas() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    seed(&db.pool).await?;
    let app = router(db.pool.clone(), Some(model()?))?;

    let cases = [
        (
            json!({
                "components": [{"category": "gpu", "component_id": 19941}],
                "games": ["Apex Legends"],
                "resolution": "3440x1440",
                "quality": "medium"
            }),
            "invalid_resolution",
        ),
        (
            json!({
                "components": [{"category": "gpu", "component_id": 19941}],
                "games": ["Apex Legends"],
                "resolution": "1080p",
                "quality": "epico"
            }),
            "invalid_quality",
        ),
        (
            json!({
                "components": [],
                "games": [],
                "resolution": "1080p",
                "quality": "medium"
            }),
            "missing_games",
        ),
        (
            json!({
                "components": [{"category": "cpu", "component_id": 19941}],
                "games": ["Apex Legends"],
                "resolution": "1080p",
                "quality": "medium"
            }),
            "component_category_mismatch",
        ),
    ];

    for (body, code) in cases {
        let (status, response) = post(&app, "/fps/simulations", &body).await?;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{code}: {response}");
        assert_eq!(response["code"], code);
    }

    db.close().await?;
    Ok(())
}

#[tokio::test]
async fn publica_el_contrato_del_simulador() -> Result<(), Box<dyn Error>> {
    let Some(db) = TestDb::open().await? else {
        return Ok(());
    };
    let app = router(db.pool.clone(), Some(model()?))?;

    let (status, body) = get(&app, "/api-docs/openapi.json").await?;
    assert_eq!(status, StatusCode::OK);
    assert!(body["paths"]["/fps/simulations"]["post"].is_object());
    for schema in [
        "SimulationRequest",
        "SimulationReport",
        "GameEstimate",
        "FpsRange",
        "SimulationStatus",
        "EstimateOrigin",
        "Confidence",
        "Classification",
        "BottleneckLabel",
    ] {
        assert!(
            body["components"]["schemas"][schema].is_object(),
            "el contrato debe incluir el esquema {schema}"
        );
    }
    assert!(
        body["paths"]["/fps/simulations"]["post"]["responses"]["503"].is_object(),
        "el contrato debe documentar que sin modelo no hay FPS"
    );

    db.close().await?;
    Ok(())
}
