//! Pruebas reales de PostgreSQL para la migración 0005 (spec 1.4).
//!
//! Cada prueba usa un esquema temporal aislado dentro de la base indicada por
//! `TEST_DATABASE_URL` (o `DATABASE_URL`). Sin esa variable se omiten para que
//! `cargo test` funcione donde no hay PostgreSQL, salvo en CI: si `CI` o
//! `REQUIRE_TEST_DATABASE` están activos, la falta de base hace fallar en vez
//! de omitir.
//!
//! Comprueban que los datos previos sobreviven la subida y la bajada cuando son
//! representables, y que una reversión incompatible aborta con un error
//! explícito sin perder datos (transacción atómica de sqlx).

use std::{
    env,
    error::Error,
    sync::atomic::{AtomicU64, Ordering},
};

use pc_builder_api::MIGRATOR;
use sqlx::{Connection, PgConnection};

static NEXT_SCHEMA: AtomicU64 = AtomicU64::new(0);

/// En CI la base es obligatoria: omitir las pruebas no puede ocultar que
/// PostgreSQL no arrancó. `CI` lo define GitHub Actions; `REQUIRE_TEST_DATABASE`
/// permite reproducir el caso localmente.
fn database_required() -> bool {
    fn enabled(name: &str) -> bool {
        env::var(name).is_ok_and(|value| {
            let value = value.trim();
            !value.is_empty() && !value.eq_ignore_ascii_case("false")
        })
    }

    enabled("CI") || enabled("REQUIRE_TEST_DATABASE")
}

struct TestDatabase {
    conn: PgConnection,
    schema: String,
}

impl TestDatabase {
    async fn open() -> Result<Option<Self>, Box<dyn Error>> {
        let url = match env::var("TEST_DATABASE_URL").or_else(|_| env::var("DATABASE_URL")) {
            Ok(url) => url,
            Err(_) if database_required() => {
                panic!(
                    "faltan TEST_DATABASE_URL y DATABASE_URL: en CI las pruebas PostgreSQL de 0005 no se omiten"
                )
            }
            Err(_) => {
                eprintln!(
                    "sin TEST_DATABASE_URL ni DATABASE_URL: se omiten las pruebas PostgreSQL de 0005"
                );
                return Ok(None);
            }
        };

        let mut conn = PgConnection::connect(&url).await?;
        let schema = format!(
            "mig_0005_{}_{}",
            std::process::id(),
            NEXT_SCHEMA.fetch_add(1, Ordering::SeqCst)
        );
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA \"{schema}\"")))
            .execute(&mut conn)
            .await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "SET search_path TO \"{schema}\""
        )))
        .execute(&mut conn)
        .await?;

        Ok(Some(Self { conn, schema }))
    }

    async fn close(mut self) -> Result<(), Box<dyn Error>> {
        sqlx::query("SET search_path TO public")
            .execute(&mut self.conn)
            .await?;
        let schema = self.schema.clone();
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA \"{schema}\" CASCADE"
        )))
        .execute(&mut self.conn)
        .await?;
        self.conn.close().await?;
        Ok(())
    }
}

struct Seed {
    source_id: i64,
    cpu_true: i64,
    cpu_false: i64,
    cpu_null: i64,
    mb_atx: i64,
    mb_micro_atx: i64,
    mb_mini_itx: i64,
    memory_ddr4: i64,
    memory_ddr5: i64,
    case_unknown: i64,
    cooler_unknown: i64,
    storage_sata: i64,
    storage_nvme: i64,
}

async fn component(
    conn: &mut PgConnection,
    source_id: i64,
    category: &str,
    name: &str,
) -> Result<i64, Box<dyn Error>> {
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO components (category, brand, name, source_id, source_record_id)
         VALUES ($1, 'Marca', $2, $3, $2)
         RETURNING id",
    )
    .bind(category)
    .bind(name)
    .bind(source_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

async fn seed_pre_0005(conn: &mut PgConnection) -> Result<Seed, Box<dyn Error>> {
    let source_id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO data_sources (
             code, name, origin_url, license, license_obligation,
             license_status, content_hash, source_version
         )
         VALUES (
             'src', 'Fuente', 'https://example.test', 'CC0', 'attribution',
             'verified', 'abc', 'v1'
         )
         RETURNING id",
    )
    .fetch_one(&mut *conn)
    .await?;

    let cpu_true = component(conn, source_id, "cpu", "cpu-true").await?;
    let cpu_false = component(conn, source_id, "cpu", "cpu-false").await?;
    let cpu_null = component(conn, source_id, "cpu", "cpu-null").await?;
    sqlx::query(
        "INSERT INTO cpu_specs (component_id, socket, tdp_w, integrated_graphics)
         VALUES ($1, 'am5', 105, TRUE), ($2, 'am5', 65, FALSE), ($3, 'am4', 35, NULL)",
    )
    .bind(cpu_true)
    .bind(cpu_false)
    .bind(cpu_null)
    .execute(&mut *conn)
    .await?;

    let mb_atx = component(conn, source_id, "motherboard", "mb-atx").await?;
    let mb_micro_atx = component(conn, source_id, "motherboard", "mb-matx").await?;
    let mb_mini_itx = component(conn, source_id, "motherboard", "mb-itx").await?;
    sqlx::query(
        "INSERT INTO motherboard_specs (component_id, socket, memory_type, form_factor)
         VALUES ($1, 'am5', 'ddr5', 'atx'),
                ($2, 'am5', 'ddr4', 'matx'),
                ($3, 'am5', 'ddr5', 'itx')",
    )
    .bind(mb_atx)
    .bind(mb_micro_atx)
    .bind(mb_mini_itx)
    .execute(&mut *conn)
    .await?;

    let memory_ddr4 = component(conn, source_id, "memory", "ram-ddr4").await?;
    let memory_ddr5 = component(conn, source_id, "memory", "ram-ddr5").await?;
    sqlx::query(
        "INSERT INTO memory_specs (component_id, memory_type, module_count, capacity_gb, rgb)
         VALUES ($1, 'ddr4', 2, 16, TRUE), ($2, 'ddr5', 2, 32, FALSE)",
    )
    .bind(memory_ddr4)
    .bind(memory_ddr5)
    .execute(&mut *conn)
    .await?;

    let gpu = component(conn, source_id, "gpu", "gpu-nvidia").await?;
    sqlx::query(
        "INSERT INTO gpu_specs (component_id, chip_brand, length_mm, tdp_w)
         VALUES ($1, 'nvidia', 300, 250)",
    )
    .bind(gpu)
    .execute(&mut *conn)
    .await?;

    let case_unknown = component(conn, source_id, "case", "case-unknown").await?;
    let case_known = component(conn, source_id, "case", "case-known").await?;
    sqlx::query(
        "INSERT INTO case_specs (
             component_id, supported_motherboard_formats,
             supported_radiator_sizes_mm
         )
         VALUES ($1, '{}'::TEXT[], '{}'::INTEGER[]),
                ($2, '{atx,micro_atx}'::TEXT[], '{240,360}'::INTEGER[])",
    )
    .bind(case_unknown)
    .bind(case_known)
    .execute(&mut *conn)
    .await?;

    let psu = component(conn, source_id, "psu", "psu-gold").await?;
    sqlx::query(
        "INSERT INTO psu_specs (component_id, wattage_w, efficiency_certification)
         VALUES ($1, 750, '80plus_gold')",
    )
    .bind(psu)
    .execute(&mut *conn)
    .await?;

    let cooler_unknown = component(conn, source_id, "cooler", "cooler-unknown").await?;
    let cooler_known = component(conn, source_id, "cooler", "cooler-known").await?;
    sqlx::query(
        "INSERT INTO cooler_specs (component_id, cooler_type, height_mm, supported_sockets)
         VALUES ($1, 'air', 150, '{}'::TEXT[]),
                ($2, 'air', 160, '{am5,am4}'::TEXT[])",
    )
    .bind(cooler_unknown)
    .bind(cooler_known)
    .execute(&mut *conn)
    .await?;

    let storage_sata = component(conn, source_id, "storage", "ssd-sata").await?;
    let storage_nvme = component(conn, source_id, "storage", "ssd-nvme").await?;
    sqlx::query(
        "INSERT INTO storage_specs (component_id, interface, form_factor)
         VALUES ($1, 'sata', 'm2'), ($2, 'nvme', '2.5')",
    )
    .bind(storage_sata)
    .bind(storage_nvme)
    .execute(&mut *conn)
    .await?;

    sqlx::query(
        "INSERT INTO component_power_connectors (component_id, connector_type, quantity)
         VALUES ($1, 'pcie_8pin', 2)",
    )
    .bind(gpu)
    .execute(&mut *conn)
    .await?;

    Ok(Seed {
        source_id,
        cpu_true,
        cpu_false,
        cpu_null,
        mb_atx,
        mb_micro_atx,
        mb_mini_itx,
        memory_ddr4,
        memory_ddr5,
        case_unknown,
        cooler_unknown,
        storage_sata,
        storage_nvme,
    })
}

async fn text(
    conn: &mut PgConnection,
    sql: &'static str,
    id: i64,
) -> Result<Option<String>, Box<dyn Error>> {
    Ok(sqlx::query_scalar::<_, Option<String>>(sql)
        .bind(id)
        .fetch_one(&mut *conn)
        .await?)
}

async fn boolean(
    conn: &mut PgConnection,
    sql: &'static str,
    id: i64,
) -> Result<Option<bool>, Box<dyn Error>> {
    Ok(sqlx::query_scalar::<_, Option<bool>>(sql)
        .bind(id)
        .fetch_one(&mut *conn)
        .await?)
}

async fn text_array(
    conn: &mut PgConnection,
    sql: &'static str,
    id: i64,
) -> Result<Option<Vec<String>>, Box<dyn Error>> {
    Ok(sqlx::query_scalar::<_, Option<Vec<String>>>(sql)
        .bind(id)
        .fetch_one(&mut *conn)
        .await?)
}

async fn migration_5_applied(conn: &mut PgConnection) -> Result<bool, Box<dyn Error>> {
    let count = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM _sqlx_migrations WHERE version = 5 AND success",
    )
    .fetch_one(&mut *conn)
    .await?;
    Ok(count == 1)
}

async fn undo_5(conn: &mut PgConnection) -> Result<Result<(), String>, Box<dyn Error>> {
    match MIGRATOR.undo(&mut *conn, 4).await {
        Ok(()) => Ok(Ok(())),
        Err(error) => Ok(Err(error.to_string())),
    }
}

async fn expect_rejected(
    conn: &mut PgConnection,
    fragment: &str,
) -> Result<String, Box<dyn Error>> {
    match undo_5(conn).await? {
        Ok(()) => Err(format!("la reversión debió fallar; faltaba el error: {fragment}").into()),
        Err(message) => {
            assert!(
                message.contains("no se puede revertir 0005"),
                "error explícito esperado, recibido: {message}"
            );
            assert!(
                message.contains(fragment),
                "el error debe señalar {fragment}, recibido: {message}"
            );
            assert!(
                migration_5_applied(conn).await?,
                "el rollback debe dejar la migración 5 aplicada"
            );
            Ok(message)
        }
    }
}

async fn data_source_snapshot(conn: &mut PgConnection, id: i64) -> Result<String, Box<dyn Error>> {
    Ok(sqlx::query_scalar::<_, String>(
        "SELECT to_jsonb(ds)::text FROM data_sources ds WHERE id = $1",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?)
}

async fn has_column(
    conn: &mut PgConnection,
    table: &str,
    column: &str,
) -> Result<bool, Box<dyn Error>> {
    let count = sqlx::query_scalar::<_, i64>(
        "SELECT count(*)
         FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND table_name = $1
           AND column_name = $2",
    )
    .bind(table)
    .bind(column)
    .fetch_one(&mut *conn)
    .await?;
    Ok(count == 1)
}

#[tokio::test]
async fn migracion_5_conserva_booleanos_y_dominios_en_ida_y_vuelta() -> Result<(), Box<dyn Error>> {
    let Some(mut db) = TestDatabase::open().await? else {
        return Ok(());
    };

    MIGRATOR.run_to(4, &mut db.conn).await?;
    let seed = seed_pre_0005(&mut db.conn).await?;
    MIGRATOR.run(&mut db.conn).await?;

    assert_eq!(
        text(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_true,
        )
        .await?,
        Some("true".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_false,
        )
        .await?,
        Some("false".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_null,
        )
        .await?,
        None
    );

    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_atx,
        )
        .await?,
        Some("atx".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_micro_atx,
        )
        .await?,
        Some("micro_atx".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_mini_itx,
        )
        .await?,
        Some("mini_itx".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT memory_type FROM memory_specs WHERE component_id = $1",
            seed.memory_ddr4,
        )
        .await?,
        Some("ddr4".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT memory_type FROM memory_specs WHERE component_id = $1",
            seed.memory_ddr5,
        )
        .await?,
        Some("ddr5".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT interface FROM storage_specs WHERE component_id = $1",
            seed.storage_sata,
        )
        .await?,
        Some("sata".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM storage_specs WHERE component_id = $1",
            seed.storage_nvme,
        )
        .await?,
        Some("2.5".to_owned())
    );

    assert_eq!(
        text_array(
            &mut db.conn,
            "SELECT license_obligations FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some(vec!["attribution".to_owned()])
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT license_verification FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("verified".to_owned())
    );
    assert_eq!(
        text_array(
            &mut db.conn,
            "SELECT supported_motherboard_form_factors FROM case_specs WHERE component_id = $1",
            seed.case_unknown,
        )
        .await?,
        None
    );
    assert_eq!(
        text_array(
            &mut db.conn,
            "SELECT supported_sockets FROM cooler_specs WHERE component_id = $1",
            seed.cooler_unknown,
        )
        .await?,
        None
    );

    MIGRATOR.undo(&mut db.conn, 4).await?;

    assert_eq!(
        boolean(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_true,
        )
        .await?,
        Some(true)
    );
    assert_eq!(
        boolean(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_false,
        )
        .await?,
        Some(false)
    );
    assert_eq!(
        boolean(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_null,
        )
        .await?,
        None
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_atx,
        )
        .await?,
        Some("atx".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_micro_atx,
        )
        .await?,
        Some("matx".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_mini_itx,
        )
        .await?,
        Some("itx".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT interface FROM storage_specs WHERE component_id = $1",
            seed.storage_sata,
        )
        .await?,
        Some("sata".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM storage_specs WHERE component_id = $1",
            seed.storage_nvme,
        )
        .await?,
        Some("2.5".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT license_obligation FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("attribution".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT license_status FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("verified".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT origin_url FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("https://example.test".to_owned())
    );
    assert_eq!(
        text_array(
            &mut db.conn,
            "SELECT supported_motherboard_formats FROM case_specs WHERE component_id = $1",
            seed.case_unknown,
        )
        .await?,
        Some(Vec::new())
    );
    assert_eq!(
        text_array(
            &mut db.conn,
            "SELECT supported_sockets FROM cooler_specs WHERE component_id = $1",
            seed.cooler_unknown,
        )
        .await?,
        Some(Vec::new())
    );

    let components: i64 = sqlx::query_scalar("SELECT count(*) FROM components")
        .fetch_one(&mut db.conn)
        .await?;
    assert_eq!(
        components, 16,
        "la ida y vuelta no puede perder componentes"
    );

    db.close().await
}

#[tokio::test]
async fn migracion_5_rechaza_modelos_de_texto_sin_perder_datos() -> Result<(), Box<dyn Error>> {
    let Some(mut db) = TestDatabase::open().await? else {
        return Ok(());
    };

    MIGRATOR.run_to(4, &mut db.conn).await?;
    let seed = seed_pre_0005(&mut db.conn).await?;
    MIGRATOR.run(&mut db.conn).await?;

    sqlx::query(
        "UPDATE cpu_specs SET integrated_graphics = 'Intel UHD 770' WHERE component_id = $1",
    )
    .bind(seed.cpu_true)
    .execute(&mut db.conn)
    .await?;

    expect_rejected(&mut db.conn, "integrated_graphics").await?;

    let data_type = sqlx::query_scalar::<_, String>(
        "SELECT data_type
         FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND table_name = 'cpu_specs'
           AND column_name = 'integrated_graphics'",
    )
    .fetch_one(&mut db.conn)
    .await?;
    assert_eq!(
        data_type, "text",
        "el rollback debe conservar el esquema nuevo"
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_true,
        )
        .await?,
        Some("Intel UHD 770".to_owned()),
        "el modelo de texto no puede perderse"
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT integrated_graphics FROM cpu_specs WHERE component_id = $1",
            seed.cpu_false,
        )
        .await?,
        Some("false".to_owned())
    );

    db.close().await
}

#[tokio::test]
async fn migracion_5_rechaza_dominios_fuera_del_anterior_sin_perder_datos()
-> Result<(), Box<dyn Error>> {
    let Some(mut db) = TestDatabase::open().await? else {
        return Ok(());
    };

    MIGRATOR.run_to(4, &mut db.conn).await?;
    let seed = seed_pre_0005(&mut db.conn).await?;
    MIGRATOR.run(&mut db.conn).await?;

    sqlx::query("UPDATE memory_specs SET memory_type = 'ddr3' WHERE component_id = $1")
        .bind(seed.memory_ddr4)
        .execute(&mut db.conn)
        .await?;
    expect_rejected(&mut db.conn, "memory_specs.memory_type").await?;
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT memory_type FROM memory_specs WHERE component_id = $1",
            seed.memory_ddr4,
        )
        .await?,
        Some("ddr3".to_owned())
    );
    sqlx::query("UPDATE memory_specs SET memory_type = 'ddr4' WHERE component_id = $1")
        .bind(seed.memory_ddr4)
        .execute(&mut db.conn)
        .await?;

    sqlx::query("UPDATE motherboard_specs SET form_factor = 'eatx' WHERE component_id = $1")
        .bind(seed.mb_atx)
        .execute(&mut db.conn)
        .await?;
    expect_rejected(&mut db.conn, "motherboard_specs.form_factor").await?;
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM motherboard_specs WHERE component_id = $1",
            seed.mb_atx,
        )
        .await?,
        Some("eatx".to_owned())
    );
    sqlx::query("UPDATE motherboard_specs SET form_factor = 'atx' WHERE component_id = $1")
        .bind(seed.mb_atx)
        .execute(&mut db.conn)
        .await?;

    sqlx::query("UPDATE storage_specs SET interface = 'sas' WHERE component_id = $1")
        .bind(seed.storage_sata)
        .execute(&mut db.conn)
        .await?;
    expect_rejected(&mut db.conn, "storage_specs.interface").await?;
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT interface FROM storage_specs WHERE component_id = $1",
            seed.storage_sata,
        )
        .await?,
        Some("sas".to_owned())
    );
    sqlx::query("UPDATE storage_specs SET interface = 'sata' WHERE component_id = $1")
        .bind(seed.storage_sata)
        .execute(&mut db.conn)
        .await?;

    sqlx::query("UPDATE storage_specs SET form_factor = '3.5' WHERE component_id = $1")
        .bind(seed.storage_nvme)
        .execute(&mut db.conn)
        .await?;
    expect_rejected(&mut db.conn, "storage_specs.form_factor").await?;
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT form_factor FROM storage_specs WHERE component_id = $1",
            seed.storage_nvme,
        )
        .await?,
        Some("3.5".to_owned())
    );
    sqlx::query("UPDATE storage_specs SET form_factor = '2.5' WHERE component_id = $1")
        .bind(seed.storage_nvme)
        .execute(&mut db.conn)
        .await?;

    sqlx::query("UPDATE data_sources SET license_verification = 'partial' WHERE id = $1")
        .bind(seed.source_id)
        .execute(&mut db.conn)
        .await?;
    expect_rejected(&mut db.conn, "license_verification").await?;
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT license_verification FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("partial".to_owned())
    );
    sqlx::query("UPDATE data_sources SET license_verification = 'verified' WHERE id = $1")
        .bind(seed.source_id)
        .execute(&mut db.conn)
        .await?;

    sqlx::query(
        "UPDATE data_sources
         SET license_obligations = ARRAY['attribution', 'share_alike']::TEXT[]
         WHERE id = $1",
    )
    .bind(seed.source_id)
    .execute(&mut db.conn)
    .await?;
    expect_rejected(&mut db.conn, "license_obligations").await?;
    assert_eq!(
        text_array(
            &mut db.conn,
            "SELECT license_obligations FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some(vec!["attribution".to_owned(), "share_alike".to_owned()])
    );

    db.close().await
}

/// Los campos nuevos de `data_sources` que la bajada elimina no pueden
/// desaparecer en silencio. Con varios campos cargados, la reversión aborta
/// completa y deja intactos esquema y metadatos.
#[tokio::test]
async fn migracion_5_rechaza_metadatos_nuevos_sin_perder_datos() -> Result<(), Box<dyn Error>> {
    let Some(mut db) = TestDatabase::open().await? else {
        return Ok(());
    };

    MIGRATOR.run_to(4, &mut db.conn).await?;
    let seed = seed_pre_0005(&mut db.conn).await?;
    MIGRATOR.run(&mut db.conn).await?;

    sqlx::query(
        "UPDATE data_sources SET
             state = 'frozen',
             format = 'json',
             registered_at = TIMESTAMPTZ '2026-12-06 12:00:00+00',
             license_detail = 'detalle de licencia',
             license_url = 'https://example.test/licencia',
             license_observed = 'CC0',
             license_observed_url = 'https://example.test/observada',
             approved_for_load = TRUE,
             hash_algorithm = 'sha512',
             hash_scope = 'archivo',
             path = 'datos/fuentes.json',
             commit_sha = 'c8bd7d3',
             notes = 'nota interna',
             reason = 'motivo'
         WHERE id = $1",
    )
    .bind(seed.source_id)
    .execute(&mut db.conn)
    .await?;

    let antes = data_source_snapshot(&mut db.conn, seed.source_id).await?;
    let message = expect_rejected(&mut db.conn, "data_sources").await?;
    for campo in [
        "state",
        "format",
        "registered_at",
        "license_detail",
        "license_url",
        "license_observed",
        "license_observed_url",
        "approved_for_load",
        "hash_algorithm",
        "hash_scope",
        "path",
        "commit_sha",
        "notes",
        "reason",
    ] {
        assert!(
            message.contains(campo),
            "el error debe señalar la columna {campo}: {message}"
        );
    }

    let despues = data_source_snapshot(&mut db.conn, seed.source_id).await?;
    assert_eq!(
        antes, despues,
        "un rollback rechazado no puede borrar ni cambiar metadatos"
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT state FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("frozen".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT notes FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("nota interna".to_owned())
    );
    assert_eq!(
        boolean(
            &mut db.conn,
            "SELECT approved_for_load FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some(true)
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT hash_algorithm FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("sha512".to_owned())
    );

    for columna in [
        "state",
        "format",
        "registered_at",
        "license_detail",
        "license_url",
        "license_observed",
        "license_observed_url",
        "approved_for_load",
        "hash_algorithm",
        "hash_scope",
        "path",
        "commit_sha",
        "notes",
        "reason",
    ] {
        assert!(
            has_column(&mut db.conn, "data_sources", columna).await?,
            "el esquema nuevo debe conservar la columna {columna}"
        );
    }
    for columna in [
        "origin_url",
        "license_status",
        "content_hash",
        "source_version",
        "license_obligation",
    ] {
        assert!(
            !has_column(&mut db.conn, "data_sources", columna).await?,
            "el esquema nuevo no debe volver a {columna}"
        );
    }
    assert!(
        migration_5_applied(&mut db.conn).await?,
        "la migración 5 debe seguir aplicada tras el rechazo"
    );

    db.close().await
}

/// `approved_for_load = TRUE` y un `hash_algorithm` distinto de `sha256` son
/// datos significativos; los valores por defecto no bloquean la bajada.
#[tokio::test]
async fn migracion_5_rechaza_aprobacion_y_hash_no_predeterminados() -> Result<(), Box<dyn Error>> {
    let Some(mut db) = TestDatabase::open().await? else {
        return Ok(());
    };

    MIGRATOR.run_to(4, &mut db.conn).await?;
    let seed = seed_pre_0005(&mut db.conn).await?;
    MIGRATOR.run(&mut db.conn).await?;

    sqlx::query("UPDATE data_sources SET approved_for_load = TRUE WHERE id = $1")
        .bind(seed.source_id)
        .execute(&mut db.conn)
        .await?;
    let message = expect_rejected(&mut db.conn, "approved_for_load").await?;
    assert!(
        message.contains("data_sources"),
        "el error debe indicar la tabla: {message}"
    );
    assert_eq!(
        boolean(
            &mut db.conn,
            "SELECT approved_for_load FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some(true)
    );

    sqlx::query("UPDATE data_sources SET approved_for_load = FALSE WHERE id = $1")
        .bind(seed.source_id)
        .execute(&mut db.conn)
        .await?;
    sqlx::query("UPDATE data_sources SET hash_algorithm = 'sha1' WHERE id = $1")
        .bind(seed.source_id)
        .execute(&mut db.conn)
        .await?;
    let message = expect_rejected(&mut db.conn, "hash_algorithm").await?;
    assert!(
        !message.contains("approved_for_load"),
        "FALSE es el valor por defecto y no puede bloquear: {message}"
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT hash_algorithm FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("sha1".to_owned())
    );

    sqlx::query("UPDATE data_sources SET hash_algorithm = 'sha256' WHERE id = $1")
        .bind(seed.source_id)
        .execute(&mut db.conn)
        .await?;
    MIGRATOR.undo(&mut db.conn, 4).await?;
    assert!(
        !migration_5_applied(&mut db.conn).await?,
        "con los valores por defecto la bajada debe completarse"
    );

    db.close().await
}

/// Sin datos adicionales en las columnas nuevas, la bajada completa y
/// restaura los nombres anteriores de `data_sources`.
#[tokio::test]
async fn migracion_5_revierte_sin_datos_adicionales() -> Result<(), Box<dyn Error>> {
    let Some(mut db) = TestDatabase::open().await? else {
        return Ok(());
    };

    MIGRATOR.run_to(4, &mut db.conn).await?;
    let seed = seed_pre_0005(&mut db.conn).await?;
    MIGRATOR.run(&mut db.conn).await?;

    assert_eq!(
        boolean(
            &mut db.conn,
            "SELECT approved_for_load FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some(false)
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT hash_algorithm FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("sha256".to_owned())
    );

    MIGRATOR.undo(&mut db.conn, 4).await?;

    for columna in [
        "state",
        "format",
        "registered_at",
        "license_detail",
        "license_url",
        "license_observed",
        "license_observed_url",
        "approved_for_load",
        "hash_algorithm",
        "hash_scope",
        "path",
        "commit_sha",
        "notes",
        "reason",
        "source_url",
        "license_verification",
        "hash",
        "version",
        "license_obligations",
    ] {
        assert!(
            !has_column(&mut db.conn, "data_sources", columna).await?,
            "la bajada debe eliminar la columna nueva {columna}"
        );
    }
    for columna in [
        "origin_url",
        "license_status",
        "content_hash",
        "source_version",
        "license_obligation",
    ] {
        assert!(
            has_column(&mut db.conn, "data_sources", columna).await?,
            "la bajada debe restaurar la columna {columna}"
        );
    }

    assert_eq!(
        text(
            &mut db.conn,
            "SELECT origin_url FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("https://example.test".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT license_status FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("verified".to_owned())
    );
    assert_eq!(
        text(
            &mut db.conn,
            "SELECT license_obligation FROM data_sources WHERE id = $1",
            seed.source_id,
        )
        .await?,
        Some("attribution".to_owned())
    );
    assert!(
        !migration_5_applied(&mut db.conn).await?,
        "la migración 5 debe quedar revertida"
    );

    db.close().await
}
