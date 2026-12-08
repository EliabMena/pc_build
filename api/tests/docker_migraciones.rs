//! Contrato del Dockerfile con las migraciones (spec 1.4).
//!
//! `sqlx::migrate!` embebe los bytes crudos de `migrations/*.sql` y calcula un
//! SHA-384 sobre ellos. Un checkout Windows con CRLF produce un checksum
//! distinto al de la base creada desde LF, y la API se niega a arrancar con
//! «migration 1 was previously applied but has been modified». La imagen debe
//! normalizar los finales de línea antes de compilar para que el binario
//! siempre coincida con los checksums históricos.

const DOCKERFILE: &str = include_str!("../Dockerfile");

fn posicion(patron: &str) -> Option<usize> {
    DOCKERFILE
        .lines()
        .position(|linea| !linea.trim_start().starts_with('#') && linea.contains(patron))
}

fn posicion_normalizacion() -> Option<usize> {
    DOCKERFILE.lines().position(|linea| {
        !linea.trim_start().starts_with('#')
            && linea.contains("migrations")
            && linea.contains("\\r")
    })
}

#[test]
fn normaliza_migraciones_antes_de_compilar() {
    let Some(normalizacion) = posicion_normalizacion() else {
        panic!("el Dockerfile debe normalizar los CRLF de migrations antes de compilar");
    };
    let Some(compilacion) = posicion("cargo build") else {
        panic!("el Dockerfile debe compilar con cargo");
    };
    assert!(
        normalizacion < compilacion,
        "la normalización debe ejecutarse antes de cargo build"
    );
}

#[test]
fn normaliza_despues_de_copiar_las_migraciones() {
    let Some(copia) = posicion("COPY migrations") else {
        panic!("el Dockerfile debe copiar migrations");
    };
    let Some(normalizacion) = posicion_normalizacion() else {
        panic!("falta la normalización de migrations");
    };
    assert!(
        copia < normalizacion,
        "la normalización debe ocurrir sobre la copia de migrations"
    );
}
