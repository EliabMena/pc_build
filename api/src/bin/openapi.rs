//! Publica el contrato OpenAPI en JSON (spec 2.1).
//!
//! Uso, desde `api/`:
//!
//! ```text
//! cargo run --quiet --bin openapi                       # por la salida estándar
//! cargo run --quiet --bin openapi -- ../openapi.json    # a un archivo UTF-8
//! ```
//!
//! El frontend genera su cliente tipado desde ese archivo o desde
//! `http://localhost:8080/api-docs/openapi.json` con el servicio en marcha.

use std::{env, fs, process::ExitCode};

use pc_builder_api::docs::ApiDoc;
use utoipa::OpenApi;

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(failure) => {
            eprintln!("no se pudo publicar el contrato OpenAPI: {failure}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let document = ApiDoc::openapi().to_pretty_json()?;

    match env::args().skip(1).collect::<Vec<_>>().as_slice() {
        [] => println!("{document}"),
        [path] => fs::write(path, format!("{document}\n"))?,
        _ => return Err("uso: openapi [ruta-del-archivo]".into()),
    }

    Ok(())
}
