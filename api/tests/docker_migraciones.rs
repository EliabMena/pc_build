//! Contrato de las migraciones con Git y Docker (spec 1.4).
//!
//! `sqlx::migrate!` embebe los bytes crudos de `migrations/*.sql` y calcula un
//! SHA-384 sobre ellos. Un checkout Windows con CRLF produce un checksum
//! distinto al de la base creada desde LF, y la API se niega a arrancar con
//! «migration 1 was previously applied but has been modified».
//!
//! La imagen Docker normaliza los finales de línea antes de compilar y
//! `.gitattributes` mantiene LF en los checkouts nuevos. Estas pruebas fijan
//! el checksum histórico real, no solo la presencia de una línea en el
//! Dockerfile.

use std::{fmt::Write, fs};

use sha2::{Digest, Sha384};

const MIGRACION: &str = "migrations/0001_catalog.up.sql";
const CHECKSUM_LF: &str = "d2aa6e8c61f205677c64c4be0abad7600b5d95c43a4980e0e84aa6bbe429f398639c2ff13ef9b5d29dd53ce4786859d0";
const CHECKSUM_CRLF: &str = "de40ece7eb5c16a6a02b8c213fde0041a6463d7ffa91afa46922084a81546577703e25e97db4e6925bb36f4d911d9411";

const DOCKERFILE: &str = include_str!("../Dockerfile");

/// Espejo de `sed -i 's/\r$//'`: elimina el retorno de carro de cada CRLF.
fn normalizar_crlf(bytes: &[u8]) -> Vec<u8> {
    let mut salida = Vec::with_capacity(bytes.len());
    let mut indice = 0;
    while indice < bytes.len() {
        if bytes[indice] == b'\r' && bytes.get(indice + 1) == Some(&b'\n') {
            salida.push(b'\n');
            indice += 2;
        } else {
            salida.push(bytes[indice]);
            indice += 1;
        }
    }
    salida
}

fn sha384(bytes: &[u8]) -> String {
    let digest = Sha384::digest(bytes);
    let mut hex = String::with_capacity(96);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

fn leer_migracion() -> Vec<u8> {
    match fs::read(MIGRACION) {
        Ok(bytes) => bytes,
        Err(error) => panic!("no se pudo leer {MIGRACION}: {error}"),
    }
}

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

#[test]
fn la_migracion_historica_conserva_su_checksum_lf() {
    let normalizado = normalizar_crlf(&leer_migracion());
    assert_eq!(
        sha384(&normalizado),
        CHECKSUM_LF,
        "la migración 0001 normalizada debe conservar el SHA-384 histórico"
    );
}

#[test]
fn un_checkout_crlf_se_normaliza_al_checksum_historico() {
    let crudo = leer_migracion();
    let tiene_crlf = crudo.windows(2).any(|par| par == b"\r\n");
    if tiene_crlf {
        assert_eq!(
            sha384(&crudo),
            CHECKSUM_CRLF,
            "el checkout CRLF debe producir el SHA-384 conocido"
        );
    }
    let normalizado = normalizar_crlf(&crudo);
    assert_eq!(
        sha384(&normalizado),
        CHECKSUM_LF,
        "normalizar los bytes debe restaurar el SHA-384 histórico"
    );
    assert!(
        !normalizado.windows(2).any(|par| par == b"\r\n"),
        "no puede quedar ningún CRLF tras la normalización"
    );
}

#[test]
fn la_normalizacion_reemplaza_solo_crlf() {
    let crudo = b"CREATE TABLE t (\r\n    id INT\r\n);\r\n";
    let esperado = b"CREATE TABLE t (\n    id INT\n);\n";
    assert_eq!(normalizar_crlf(crudo), esperado);
    assert_ne!(sha384(crudo), sha384(esperado));
}

#[test]
fn gitattributes_fija_lf_solo_en_migraciones() {
    let texto = match fs::read_to_string("../.gitattributes") {
        Ok(texto) => texto,
        Err(error) => panic!("falta .gitattributes en la raíz: {error}"),
    };
    let regla = texto
        .lines()
        .map(str::trim)
        .filter(|linea| !linea.is_empty() && !linea.starts_with('#'))
        .find(|linea| linea.split_whitespace().next() == Some("api/migrations/*.sql"));
    let Some(regla) = regla else {
        panic!("falta la regla acotada api/migrations/*.sql en .gitattributes");
    };
    let campos: Vec<&str> = regla.split_whitespace().collect();
    assert!(
        campos.contains(&"text") && campos.contains(&"eol=lf"),
        "la regla debe fijar text eol=lf, recibido: {regla}"
    );
}
