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

    fn down_sql(version: i64) -> Option<&'static str> {
        MIGRATOR
            .iter()
            .find(|migration| {
                migration.version == version && migration.migration_type.is_down_migration()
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

    #[test]
    fn campos_de_categoria_siguen_el_informe_1_2() {
        let Some(sql) = up_sql(5) else {
            panic!("falta la migración 5 de subida");
        };

        for required in [
            "ALTER COLUMN integrated_graphics TYPE TEXT",
            "RENAME COLUMN chip_brand TO chip_manufacturer",
            "RENAME COLUMN tdp_w TO power_consumption_w",
            "RENAME COLUMN rgb TO lighting",
            "RENAME COLUMN height_mm TO air_height_mm",
            "RENAME COLUMN supported_motherboard_formats",
            "RENAME COLUMN supported_radiator_sizes_mm TO supported_radiators_mm",
            "'ddr3', 'ddr4', 'ddr5'",
            "'nvidia', 'amd', 'intel'",
            "'sata', 'nvme', 'sas', 'pcie', 'msata', 'u2', 'pata'",
            "'m2', '2.5', '3.5', 'msata', 'pcie'",
        ] {
            assert!(
                sql.contains(required),
                "la migración 5 debe contener: {required}"
            );
        }
    }

    #[test]
    fn fuente_de_datos_igual_a_fuentes_json() {
        let Some(sql) = up_sql(5) else {
            panic!("falta la migración 5 de subida");
        };

        for required in [
            "RENAME COLUMN origin_url TO source_url",
            "RENAME COLUMN license_status TO license_verification",
            "RENAME COLUMN content_hash TO hash",
            "RENAME COLUMN source_version TO version",
            "ADD COLUMN state TEXT",
            "ADD COLUMN format TEXT",
            "ADD COLUMN registered_at TIMESTAMPTZ",
            "ADD COLUMN license_detail TEXT",
            "ADD COLUMN license_url TEXT",
            "ADD COLUMN license_observed TEXT",
            "ADD COLUMN license_observed_url TEXT",
            "ADD COLUMN approved_for_load BOOLEAN NOT NULL DEFAULT FALSE",
            "ADD COLUMN hash_algorithm TEXT NOT NULL DEFAULT 'sha256'",
            "ADD COLUMN hash_scope TEXT",
            "ADD COLUMN path TEXT",
            "ADD COLUMN commit_sha TEXT",
            "ADD COLUMN notes TEXT",
            "ADD COLUMN reason TEXT",
        ] {
            assert!(
                sql.contains(required),
                "la fuente debe tener el campo: {required}"
            );
        }
    }

    #[test]
    fn faltantes_son_null_y_no_vacios() {
        let Some(sql) = up_sql(5) else {
            panic!("falta la migración 5 de subida");
        };

        for required in [
            "supported_motherboard_form_factors DROP NOT NULL",
            "supported_sockets DROP NOT NULL",
            "cardinality(supported_motherboard_form_factors) > 0",
            "cardinality(supported_radiators_mm) > 0",
            "cardinality(supported_sockets) > 0",
            "btrim(integrated_graphics) <> ''",
            "btrim(efficiency_certification) <> ''",
            "btrim(connector_type) <> ''",
        ] {
            assert!(
                sql.contains(required),
                "un dato faltante debe quedar NULL: {required}"
            );
        }

        assert!(
            !sql.contains("integrated_graphics BOOLEAN"),
            "un vacío de `graphics` no demuestra ausencia de gráficos integrados"
        );
    }

    #[test]
    fn la_migracion_5_restaura_el_esquema_anterior() {
        let Some(sql) = down_sql(5) else {
            panic!("falta la migración 5 de bajada");
        };

        for required in [
            "ALTER COLUMN supported_sockets SET NOT NULL",
            "ALTER COLUMN supported_motherboard_form_factors",
            "RENAME COLUMN chip_manufacturer TO chip_brand",
            "RENAME COLUMN power_consumption_w TO tdp_w",
            "RENAME COLUMN lighting TO rgb",
            "ALTER COLUMN integrated_graphics TYPE BOOLEAN",
            "RENAME COLUMN source_url TO origin_url",
        ] {
            assert!(
                sql.contains(required),
                "la reversión debe restaurar: {required}"
            );
        }

        assert!(
            sql.contains("no se puede revertir 0005"),
            "la reversión debe rechazar datos incompatibles con un error explícito"
        );
        for required in [
            "approved_for_load IS DISTINCT FROM FALSE",
            "hash_algorithm IS DISTINCT FROM 'sha256'",
            "columnas_con_datos",
        ] {
            assert!(
                sql.contains(required),
                "la reversión no puede borrar metadatos en silencio: {required}"
            );
        }
        assert!(
            !sql.contains("SET form_factor = NULL")
                && !sql.contains("SET memory_type = NULL")
                && !sql.contains("SET interface = NULL"),
            "la reversión no puede convertir dominios válidos en NULL"
        );
    }
}
