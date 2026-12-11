# Revisión UI

Base: `origin/main` df2b1c4. L0, L1 Dashboard, L2 FPS y L3 Comparar hechos; catálogo/modal, L3 Armador/visor, L4 y L5 Compartida pendientes.

## L0 — Base (hecho)
IBM Plex local, radios 0–2 px, controles rectangulares, sin sombras/degradados/blur. Foco global 2 px; objetivos 44 px; deshabilitados legibles. Carga, vacío y error en español con reintento.

## L1 — Dashboard (hecho)
Registro horizontal bajo cabecera compacta. Encabezados `title-md`; paneles `surface-container-lowest` con reglas de 2 px; vacíos por gráfica y global. Errores primero. Cifras mono tabulares; solo tokens.
Criterios: vacíos nombran su métrica; datos, carga y error con notas y reintento; 390/1440 claro/oscuro sin desbordamiento. Pruebas simuladas sin BD; `typecheck`, `test` y `build` verdes.
Reproducción: `mock-api-dashboard.ts --port 8082 --mode data|parcial|vacio`; `API_URL=http://localhost:8082 bunx vite dev --port 3101`.

## L1 contrato — API completitud (pendiente)
Campos desconocidos, presencia, total, filtro y orden antes de paginar. Requiere aprobación del contrato.

## L2 — FPS (hecho)
Riel `01 Configuración`/`02 Juegos` y área `03 Resultados`. Una principal: completar CPU/GPU o agregar juego. Resultados con rango mono, Estimado, confianza, clasificación y mensajes de la API; sin datos, sin cifra ni barra. Nota de dataset fija; faltantes sin enlaces.
Archivos: `routes/fps.tsx`, `components/fps-panel.tsx`, `aviso-piezas-faltantes.tsx`, `lib/fps.ts`, `styles.css`, `scripts/mock-api-fps.ts`, `routes/-fps.test.tsx`.
Criterios: formulario disponible sin piezas y mensaje de API; sin datos no hay cifra ni barra; 390/1440 claro/oscuro, foco y 44 px; `typecheck`, `test` (643), `build` verdes.
Reproducción: `mock-api-fps.ts --port 8083 --mode data|sin-datos|error`; `API_URL=http://localhost:8083 bunx vite dev --port 3102`.

## L3 — Comparar (hecho)
Lote `ui-review L3 Comparar` sobre `df2b1c4`. Una acción destacada «Crear configuración»; vacío con «Abrir armador» y entrada compacta etiquetada. Tabla como área principal y controles en riel (móvil: resultados primero). Diferencias con «Difiere» y regla de 2 px, no solo color. «Mejor» solo con precios completos y valores presentes; nunca ganador general. Se conservan agregar, quitar, recuperar, reintento, deshacer y límite de tres. Sin cálculos ni datos nuevos.
Archivos: `routes/comparar.tsx`, `components/estado-vacio-comparacion.tsx`, `agregar-por-enlace.tsx`, `value-comparison.tsx`, `lib/costo-beneficio.ts`, `styles.css`, `scripts/mock-api-comparar.ts` y pruebas.
Criterios: 1. vacío con una acción y entrada compacta; agregar/quitar/recuperar sin superar tres. 2. tabla primero; diferencias con etiqueta y regla; «Mejor» con datos comparables. 3. fixtures sin BD: vacío, datos, error y reintento; teclado, 390/1440, claro/oscuro; `typecheck`, `test` (650) y `build` verdes.
Reproducción: `mock-api-comparar.ts --port 8084 --mode data|error`; `API_URL=http://localhost:8084 bunx vite dev --port 3103`.

## Catálogo/modal (pendiente)
Tabla densa, filtros en URL y modal; pestañas `rounded-full` en `catalogo.tsx`.

## L3 — Armador/visor (pendiente)
Espacios numerados, canvas con panel integrado, controles rectangulares; píldoras en `controles-vista-panel.tsx`. Prevalece AGENTS §3: sin vista 2D.

## L4 — Inicio (pendiente)
Titular izquierdo, registro clave–valor, índice numerado; píldoras y trío de tarjetas en `index.tsx`.

## L5 — Compartida (pendiente)
Compartida sin reintento.

## Siguiente
L3 Armador/visor.
