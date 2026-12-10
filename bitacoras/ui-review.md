# Revisión UI

Base: a2c81f6 (PR #51). L0 aplicado; L1–L5 pendientes.

## L0 — Base (hecho)
Tema por variables, IBM Plex local (Sans, Condensed, Mono), radios 0–2 px, botones/pestañas/insignias rectangulares, sin sombras, degradados, blur ni brand-magenta/blue/purple. Foco global 2 px; objetivos de 44 px; deshabilitados legibles; nav móvil envuelve. Carga, vacío y error en español con reintento.

## L1 — API completitud (pendiente)
Campos desconocidos, presencia, total, filtro y orden antes de paginar. Requiere aprobación del contrato.

## L2 — Catálogo/modal (pendiente)
Tabla densa, filtros en URL y modal; pestañas `rounded-full` en `catalogo.tsx`.

## L3 — Armador/visor (pendiente)
Espacios numerados, canvas con panel integrado, controles rectangulares; píldoras en `controles-vista-panel.tsx`. Prevalece AGENTS §3: sin vista 2D.

## L4 — Inicio (pendiente)
Titular izquierdo, registro clave–valor, índice numerado; píldoras y trío de tarjetas en `index.tsx`.

## L5 — FPS/comparar/dashboard/compartida (pendiente)
Riel y tablas; píldoras en `fps.tsx` y `comparar.tsx`; dashboard con códigos; compartida sin reintento.

## Verificación L0
`bun run typecheck`, `bun test` (578), `bun run build`; capturas 1440/390, claro/oscuro en 7 pantallas.

## Siguiente
L1 o L2. Resolver la colisión con `bitacoras/ui-review.md` no versionado del checkout principal.
