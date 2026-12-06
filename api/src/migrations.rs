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
}
