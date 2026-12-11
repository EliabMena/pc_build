# Revisión UI

Base: L0–L3 `df2b1c4`; L4 `c30e1f2`. L0: IBM Plex local, radios 0–2 px, rectángulos, sin sombras/degradados/blur, foco 2 px, objetivos 44 px, reintento. Hechos L0–L4; pendientes catálogo/modal, L3 Armador/visor, Inicio, L5 Compartida y contrato API (campos, presencia, total, filtro y orden).

## L1 — Dashboard (hecho)
Registro horizontal; `title-md`; paneles `surface-container-lowest` con regla de 2 px; vacíos por gráfica y global; errores primero; cifras mono tabulares; solo tokens.
Criterios: vacíos con su métrica; estados con notas y reintento; 390/1440 claro/oscuro sin desbordamiento; pruebas sin BD; `typecheck`, `test`, `build` verdes.
Repro: `mock-api-dashboard.ts` (8082, data|parcial|vacio); `API_URL=http://localhost:8082 bunx vite dev --port 3101`.

## L2 — FPS (hecho)
Riel `01 Configuración`/`02 Juegos` y `03 Resultados`. Una principal: completar CPU/GPU o agregar juego. Resultados con rango mono, Estimado, confianza, clasificación y mensajes de la API; sin datos no hay cifra ni barra. Nota de dataset fija; faltantes sin enlaces.
Archivos: `routes/fps.tsx`, `components/fps-panel.tsx`, `scripts/mock-api-fps.ts` y pruebas.
Criterios: formulario disponible sin piezas; 390/1440 claro/oscuro, foco y 44 px; `typecheck`, `test` (643), `build` verdes.
Repro: `mock-api-fps.ts` (8083, data|sin-datos|error); `API_URL=http://localhost:8083 bunx vite dev --port 3102`.

## L3 — Comparar (hecho)
Una acción «Crear configuración»; vacío con «Abrir armador» y entrada compacta. Tabla principal y controles en riel (móvil: resultados primero). «Difiere» con regla de 2 px, no solo color. «Mejor» solo con precios completos y valores presentes; nunca ganador general. Se conservan agregar, quitar, recuperar, reintento, deshacer y límite de tres; sin cálculos ni datos nuevos.
Archivos: `routes/comparar.tsx`, `components/value-comparison.tsx`, `scripts/mock-api-comparar.ts` y pruebas.
Criterios: 1. vacío con una acción y entrada compacta; agregar/quitar/recuperar sin superar tres. 2. tabla primero; diferencias con etiqueta y regla; «Mejor» comparable. 3. sin BD: vacío, datos, error y reintento; teclado, 390/1440, claro/oscuro; `typecheck`, `test` (650), `build` verdes.
Repro: `mock-api-comparar.ts` (8084, data|error); `API_URL=http://localhost:8084 bunx vite dev --port 3103`.

## L4 — Coherencia final Dashboard/FPS/Comparar (hecho)
Cabeceras compactas; secciones `title-md`; notas `label-sm` mayúscula. Dashboard conserva totales horizontales y no usa riel (instrucción explícita). Input de FPS: borde 1 px, foco 2 px con 2 px de separación, verificado claro/oscuro. Sin tokens, dependencias ni valores nuevos.
Archivos: `routes/dashboard.tsx`, `routes/comparar.tsx`, `components/value-comparison.tsx`, `ui-l4.test.ts`.
Criterios: 1. cabeceras y títulos coherentes; notas con un solo estilo. 2. totales horizontales sin riel; foco de FPS 1/2 px. 3. 390/1440 claro/oscuro sin desbordamiento; `typecheck`, `test` (655), `build` verdes.

## Catálogo/modal (pendiente)
Tabla densa, filtros en URL y modal; píldoras `rounded-full` en `catalogo.tsx`.

## L3 — Armador/visor (pendiente)
Espacios numerados, canvas con panel integrado, controles rectangulares; píldoras en `controles-vista-panel.tsx`. Sin vista 2D (AGENTS §3).

## Inicio (pendiente)
Titular izquierdo, registro clave–valor, índice numerado; píldoras y trío de tarjetas en `index.tsx`.

## L5 — Compartida (pendiente)
Sin reintento.
