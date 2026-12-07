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
| Docker + Compose | `infra/` (solo local) |

Todo se fija con versión exacta y lockfile. No se usa `latest` ni rangos.

## Puesta en marcha

Con Docker + Compose, desde cero:

```bash
cp .env.example .env   # ajustar puertos o credenciales si hace falta
bun run infra          # docker compose up --build
```

| Servicio | URL |
| :--- | :--- |
| Web | `http://localhost:3000` (muestra "API conectada") |
| API | `http://localhost:8080/health` |
| PostgreSQL | `localhost:5432` (vacía, lista para migraciones) |

Para bajar el entorno: `bun run infra:down`. Los datos persisten en el volumen `pc-builder_pgdata`; `docker compose down -v` los borra.

También se puede trabajar por área sin contenedores:

```bash
bun install --cwd web
uv sync --directory datos
bun run dev:web
```

La web queda en `http://localhost:3000`. La URL de la API no se asume: sale de la variable `API_URL`, que se lee del entorno del proceso (no del `.env` de Compose). Por ejemplo:

```bash
# Bash
API_URL=http://127.0.0.1:8080 bun run dev:web

# PowerShell
$env:API_URL = 'http://127.0.0.1:8080'; bun run dev:web
```

Sin `API_URL`, la web arranca pero el loader muestra "API sin conexión". Las peticiones del servidor se abortan a los 3 s para que una API que no responde no bloquee el SSR.

### Cliente tipado de la API

El cliente se genera desde el contrato OpenAPI que publica la API; la web no escribe tipos a mano:

```bash
cd web
OPENAPI_URL=http://127.0.0.1:8080/api-docs/openapi.json bun run gen:api  # descarga y regenera contrato, tipos y huella
bun run check:api        # comprueba tipos y huella contra el contrato versionado (sin red)
bun run check:api:live   # además compara con el contrato publicado por la API
```

`web/openapi.json`, `web/src/api/schema.d.ts` y `web/openapi.lock.json` se versionan. Si la API cambia el contrato, `check:api` falla hasta regenerar.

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
| `bun run infra` | `docker compose up --build` (base, API y web) |
| `bun run infra:down` | `docker compose down` |
| `bun run verify` | Las tres áreas en orden |

Cada área también se puede construir y probar sola desde su carpeta.

## Convenciones

- Código, tablas y JSON en inglés y `snake_case`. UI, errores y comentarios en español.
- Una rama por spec (`spec/0.1-repositorio-convenciones`) y un commit con el id del spec.
- Sin secretos en el repositorio: todo por variables de entorno (`.env.example` documenta las locales).
- Sin login ni datos personales.

## Datos y modelos

- Los datos de piezas, precios, FPS y compatibilidad salen de PostgreSQL. No se escriben en el código.
- `modelos/` es el paquete 3D original del proyecto (formas básicas de three.js).
  Se usa tal cual, solo lectura; los detalles están en `specs/anexo-A-modelos-3d.md`.
