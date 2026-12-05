# PC Builder

Armador de PCs: catálogo, validación de compatibilidad, estimación de FPS y visor 3D.
El backend es la única fuente de verdad; la web y el visor solo muestran lo que responde la API.

## Estructura

| Ruta | Contenido |
| :--- | :--- |
| `api/` | API en Rust (Axum, sqlx). Migraciones de base de datos |
| `web/` | Frontend en Bun + React + TanStack Start (incluye el visor 3D) |
| `datos/` | Pipeline en Python para descargar, limpiar y cargar el catálogo |
| `modelos/` | Paquete 3D de solo lectura. No se modifica hasta los specs 4.1 y 6.2 |
| `specs/` | Un archivo por spec. Empezar por `specs/00-indice.md` |
| `bitacoras/` | Notas de avance por spec |
| `infra/` | Compose del entorno local (se implementa en el spec 0.2) |
| `design/` | Mockups de referencia de la interfaz |

Reglas del proyecto: `AGENTS.md`. Stack y comandos: `stack.md`.

## Requisitos

| Herramienta | Versión |
| :--- | :--- |
| Rust | 1.100.1 (`api/rust-toolchain.toml`) |
| Bun | 1.4.4 (`package.json`) |
| uv + Python | 3.15.2 (`datos/.python-version`) |
| Docker + Compose | Solo desde el spec 0.2 |

Todo se fija con versión exacta y lockfile. No se usa `latest` ni rangos.

## Puesta en marcha

Con el spec 0.1 solo arranca la web. PostgreSQL, la API HTTP y Compose llegan en 0.2 y 2.1.

```bash
bun install --cwd web
uv sync --directory datos
cargo build --manifest-path api/Cargo.toml
bun run dev:web
```

La web queda en `http://localhost:3000`.

## Verificación

Los mismos comandos corren en CI (spec 0.3):

```bash
bun run verify
```

| Atajo | Comando que ejecuta |
| :--- | :--- |
| `bun run api` | `cargo fmt --check` · `cargo clippy --all-targets -- -D warnings` · `cargo test` |
| `bun run web` | `bun run typecheck` · `bun test` · `bun run build` |
| `bun run datos` | `uv run pytest` |
| `bun run verify` | Las tres áreas en orden |

Cada área también se puede construir y probar sola desde su carpeta.

## Convenciones

- Código, tablas y JSON en inglés y `snake_case`. UI, errores y comentarios en español.
- Una rama por spec (`spec/0.1-repositorio-convenciones`) y un commit con el id del spec.
- Sin secretos en el repositorio: todo por variables de entorno (el ejemplo `.env.example` llega con el spec 0.2).
- Sin login ni datos personales.

## Datos y modelos

- Los datos de piezas, precios, FPS y compatibilidad salen de PostgreSQL. No se escriben en el código.
- `modelos/` es el paquete 3D original del proyecto (formas básicas de three.js).
  Se usa tal cual, solo lectura; los detalles están en `specs/anexo-A-modelos-3d.md`.
