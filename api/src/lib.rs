//! Núcleo de la API de PC Builder.
//!
//! El servidor HTTP, el contrato OpenAPI y la conexión a PostgreSQL
//! llegan en el spec 2.1.

/// Versión del paquete, tomada de `Cargo.toml`.
pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg(test)]
mod tests {
    use super::version;

    #[test]
    fn version_no_esta_vacia() {
        assert!(!version().is_empty());
    }
}
