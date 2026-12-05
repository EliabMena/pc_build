# Stack — PC Builder

Fuente de verdad técnica. Nada fuera de esta lista sin permiso del orquestador.

**Versiones:** al iniciar (0.1, 0.2), buscar versión estable actual y fijarla exacta. Prohibido `latest` y rangos. Lockfiles al repo. TanStack Start es joven: fijar versión y revisar su estado antes de empezar.

---

## 1. Tecnologías por área

### Backend — `api/`
| Tecnología | Uso |
| :--- | :--- |
| Rust + Tokio | Lenguaje y runtime |
| Axum | HTTP |
| sqlx | PostgreSQL, migraciones, consultas verificadas en compilación (modo offline, `.sqlx/` al repo) |
| utoipa + utoipa-swagger-ui | OpenAPI y docs |
| serde | JSON |
| tracing | Logs sin datos personales |
| tower_governor | Límite de peticiones por origen |

### Frontend — `web/`
| Tecnología | Uso |
| :--- | :--- |
| Bun | Paquetes, scripts, pruebas (`bun test`) |
| TypeScript `strict` | Lenguaje. Sin `any` |
| React + TanStack Start | App y SSR |
| TanStack Router + Query | Rutas (filtros en URL) y caché |
| openapi-typescript + openapi-fetch | Cliente generado desde OpenAPI |
| Tailwind CSS | Estilos, responsive, tema claro/oscuro |
| three + @react-three/fiber | Visor 3D. Modelos de `modelos/` entran con `<primitive>` |
| Recharts | Gráficas del dashboard |

### Datos — `datos/`
| Tecnología | Uso |
| :--- | :--- |
| Python + uv | Lenguaje y entorno |
| pandas | Limpieza y transformación |
| rapidfuzz | Emparejar nombres (1.3) |
| scikit-learn | Modelo de FPS (2.6) |
| psycopg | Carga a PostgreSQL |
| pytest | Pruebas |

Descarga de datasets con la librería estándar de Python.

### Infra — `infra/`
| Tecnología | Uso |
| :--- | :--- |
| PostgreSQL | Base de datos. Versión mayor fijada en Compose |
| Docker + Compose | Solo entorno local |
| GitHub Actions | Solo CI: corre los comandos de §4 en cada push. Fallo bloquea integración a la rama principal |

Despliegue y producción: fuera de alcance por ahora.

---

## 2. Estructura del repo

```
api/         API Rust (migraciones sqlx aquí)
web/         Frontend + visor 3D
datos/       Pipeline Python
modelos/     Paquete 3D (solo lectura)
specs/       Specs
bitacoras/   Bitácoras por spec
infra/       Compose (local)
.github/workflows/  CI (GitHub Actions)
AGENTS.md
stack.md
README.md    Levantar local en mínimos pasos
.env.example Variables de ejemplo (`.env` real no se versiona)
```

Cada área se construye y prueba sola.

---

## 3. Convenciones

- **Idioma:** código, tablas y JSON en inglés, `snake_case` (ej. `model_key`). UI, errores y comentarios en español.
- **Ramas y commits:** ver `AGENTS.md` §1.7. Scopes: `api`, `web`, `datos`, `infra`, `modelos`.
- **Salud:** `GET /health`, incluye estado de la base de datos.
- **Esquema:** solo `api/` crea migraciones (versionadas, reversibles). `datos/` nunca crea ni altera tablas.
- **Config:** variables de entorno. Nunca en código.
- **Prohibido:**
  - `unwrap()` / `expect()` en producción de la API (solo en pruebas).
  - `any` en TypeScript.
  - Calcular compatibilidad, consumo o FPS en `web/`.
  - Importar `three` en código de servidor (SSR). Visor: import dinámico, solo cliente.
  - Tocar `modelos/` salvo en 4.1 y 6.2.

---

## 4. Comandos de verificación (antes de cerrar spec)

Scripts de `bun` se definen en 0.1. Solo correr las áreas que el spec toca.

| Área | Comandos |
| :--- | :--- |
| `api/` | `cargo fmt --check` · `cargo clippy --all-targets -- -D warnings` · `cargo test` |
| `web/` | `bun run typecheck` (`tsc --noEmit`) · `bun test` · `bun run build` |
| `datos/` | `uv run pytest` |
| `infra/` | `docker compose up --build` y `GET /health` responde |
