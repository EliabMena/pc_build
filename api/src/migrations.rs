//! Migraciones versionadas y reversibles de PostgreSQL (spec 1.4).
//!
//! Solo `api/` crea o altera el esquema; `datos/` únicamente carga filas.

use sqlx::migrate::Migrator;

/// Migraciones embebidas en el binario al compilar.
pub static MIGRATOR: Migrator = sqlx::migrate!("./migrations");

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::MIGRATOR;

    #[test]
    fn incluye_migraciones() {
        assert!(MIGRATOR.iter().count() > 0);
    }

    #[test]
    fn cada_version_es_reversible() {
        let up: BTreeSet<i64> = MIGRATOR
            .iter()
            .filter(|migration| migration.migration_type.is_up_migration())
            .map(|migration| migration.version)
            .collect();
        let down: BTreeSet<i64> = MIGRATOR
            .iter()
            .filter(|migration| migration.migration_type.is_down_migration())
            .map(|migration| migration.version)
            .collect();

        assert!(!up.is_empty(), "no hay migraciones de subida");
        assert_eq!(up, down, "cada subida debe tener su bajada");
    }

    fn up_sql(version: i64) -> Option<&'static str> {
        MIGRATOR
            .iter()
            .find(|migration| {
                migration.version == version && migration.migration_type.is_up_migration()
            })
            .map(|migration| migration.sql.as_ref())
    }

    #[test]
    fn fps_benchmarks_exigen_rango_minimo_y_maximo() {
        let Some(sql) = up_sql(2) else {
            panic!("falta la migración 2 de subida");
        };

        assert!(
            sql.contains("fps_min NUMERIC(7, 2) NOT NULL"),
            "fps_min debe ser obligatorio"
        );
        assert!(
            sql.contains("fps_max NUMERIC(7, 2) NOT NULL"),
            "fps_max debe ser obligatorio"
        );
        assert!(
            sql.contains("CHECK (fps_min <= fps_max)"),
            "el rango debe estar ordenado"
        );
        assert!(
            !sql.contains("fps_min IS NULL") && !sql.contains("fps_max IS NULL"),
            "ningún extremo del rango puede quedar vacío"
        );
    }

    #[test]
    fn fps_benchmarks_no_inventan_promedio() {
        let Some(sql) = up_sql(2) else {
            panic!("falta la migración 2 de subida");
        };

        assert!(
            !sql.contains("fps_avg"),
            "el FPS se guarda como rango; un punto usa extremos iguales"
        );
    }
}
