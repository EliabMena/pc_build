# Revisión UI

Base: `origin/main` df616fd. L0 y L1 Dashboard aplicados; L2–L5 pendientes.

## L0 — Base (hecho)
Tema por variables, IBM Plex local (Sans, Condensed, Mono), radios 0–2 px, botones/pestañas/insignias rectangulares, sin sombras, degradados, blur ni brand-magenta/blue/purple. Foco global 2 px; objetivos de 44 px; deshabilitados legibles; nav móvil envuelve. Carga, vacío y error en español con reintento.

## L1 — Dashboard (hecho)
Cabecera compacta y registro horizontal de totales bajo ella, con consultas y cobertura tal como las publica la API. Encabezados de sección en `title-md`; paneles `surface-container-lowest` separados por reglas de 2 px; vacíos `surface-container-low` independientes por gráfica; vacío global solo si todas las métricas están vacías. Errores de compatibilidad primero, luego gráficas, piezas y juegos. Cifras monoespaciadas y tabulares; sin tarjetas anidadas, sin porcentajes, periodos ni gravedad inventados. Solo tokens existentes.

Criterios:
1. Con piezas y errores presentes y ambas gráficas vacías se ven los datos y cada vacío nombra solo su métrica; con todo vacío aparece el vacío global. Pruebas con respuestas simuladas, sin tocar la BD.
2. Datos, carga y error conservan valores, notas, español y reintento; gráficas decorativas con lista accesible de etiqueta y valor; sin datos personales.
3. En 390 y 1440 px, claro y oscuro: sin desbordamiento horizontal, registro adaptable, foco global visible; `bun run typecheck`, `bun test` y `bun run build` en verde.

Reproducción aislada sin BD: `bun web/scripts/mock-api-dashboard.ts --port 8082 --mode data|parcial|vacio`; en otra terminal `API_URL=http://localhost:8082 bunx vite dev --port 3101`; luego `playwright-cli -s=l1 open http://localhost:3101/dashboard`, `resize 390 844`, `set-color-scheme dark`, `screenshot --full-page`. CSS: `eval "async () => (await fetch('/src/styles.css')).status"` → 200.

La propuesta de L1 Dashboard es distinta del L1 de contrato del catálogo; no lo sustituye.

## L1 contrato — API completitud (pendiente)
Campos desconocidos, presencia, total, filtro y orden antes de paginar. Requiere aprobación del contrato.

## L2 — Catálogo/modal (pendiente)
Tabla densa, filtros en URL y modal; pestañas `rounded-full` en `catalogo.tsx`.

## L3 — Armador/visor (pendiente)
Espacios numerados, canvas con panel integrado, controles rectangulares; píldoras en `controles-vista-panel.tsx`. Prevalece AGENTS §3: sin vista 2D.

## L4 — Inicio (pendiente)
Titular izquierdo, registro clave–valor, índice numerado; píldoras y trío de tarjetas en `index.tsx`.

## L5 — FPS/comparar/compartida (pendiente)
Riel y tablas; píldoras en `fps.tsx` y `comparar.tsx`; compartida sin reintento.

## Verificación L0
`bun run typecheck`, `bun test` (578), `bun run build`; capturas 1440/390, claro/oscuro en 7 pantallas.

## Siguiente
L2 o L3. Resolver la colisión con `bitacoras/ui-review.md` no versionado del checkout principal.
