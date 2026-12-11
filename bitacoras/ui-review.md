# Revisión UI

Base L0–L3 `df2b1c4`, L4 `c30e1f2`; hechos L0–L4; pendientes catálogo/modal, Armador/visor, Inicio, L5 Compartida, contrato API.

## L0 Base
IBM Plex; radios 0–2 px; controles rectangulares; sin sombras/degradados/blur; foco 2 px; objetivos 44 px; deshabilitados legibles; carga/vacío/error en español con reintento.

## L1 Dashboard
Registro horizontal, cabecera compacta; `title-md`; paneles `surface-container-lowest` con reglas 2 px; vacíos por gráfica/global; errores primero; cifras mono tabulares; solo tokens.
Criterios: vacíos con su métrica; datos/carga/error con notas y reintento; 390/1440 claro/oscuro sin desbordamiento; fixtures sin BD; `typecheck`/`test`/`build` OK.
Repro: `mock-api-dashboard.ts` 8082 data|parcial|vacio; `vite dev` 3101 `API_URL`.

## L1 contrato — API completitud
Campos desconocidos, presencia, total, filtro y orden antes de paginar; requiere aprobación.

## L2 FPS
Riel `01 Configuración`/`02 Juegos` y `03 Resultados`; una principal: completar CPU/GPU o agregar juego. Resultados: rango mono, Estimado, confianza, clasificación y mensajes de API; sin datos, sin cifra ni barra. Nota de dataset fija; faltantes sin enlaces.
Archivos: `fps.tsx`, `fps-panel.tsx`, `aviso-piezas-faltantes.tsx`, `fps.ts`, `styles.css`, `mock-api-fps.ts`, `-fps.test.tsx`.
Criterios: formulario sin piezas y mensaje de API; 390/1440 claro/oscuro, foco y 44 px; `typecheck`/`test` (643)/`build` OK.
Repro: `mock-api-fps.ts` 8083 data|sin-datos|error; `vite dev` 3102 `API_URL`.

## L3 Comparar
Acción «Crear configuración»; vacío con «Abrir armador» y entrada compacta etiquetada. Tabla principal; controles en riel (móvil: resultados primero). «Difiere» con regla 2 px, no solo color. «Mejor» solo con precios completos y valores presentes; nunca ganador general. Conserva agregar/quitar/recuperar/reintento/deshacer y máximo tres; sin cálculos ni datos nuevos.
Archivos: `comparar.tsx`, `estado-vacio-comparacion.tsx`, `agregar-por-enlace.tsx`, `value-comparison.tsx`, `costo-beneficio.ts`, `styles.css`, `mock-api-comparar.ts`, pruebas.
Criterios: 1. vacío con una acción y entrada compacta; agregar/quitar/recuperar sin superar tres. 2. tabla primero; diferencias con etiqueta/regla; «Mejor» con datos comparables. 3. fixtures sin BD: vacío/datos/error/reintento; teclado, 390/1440, claro/oscuro; `typecheck`/`test` (650)/`build` OK.
Repro: `mock-api-comparar.ts` 8084 data|error; `vite dev` 3103 `API_URL`.

## L4 Coherencia final Dashboard/FPS/Comparar
Cabeceras compactas; secciones `title-md`; notas `label-sm` mayúscula. Dashboard: totales horizontales sin riel (explícito). FPS input: borde 1 px, foco 2 px offset 2 px, claro/oscuro verificado. Sin tokens/dependencias/valores nuevos.
Archivos: `dashboard.tsx`, `comparar.tsx`, `value-comparison.tsx`, `ui-l4.test.ts`.
Criterios: 1. cabeceras/títulos/notas coherentes. 2. totales sin riel; foco FPS 1/2 px. 3. 390/1440 claro/oscuro sin desbordamiento; `typecheck`/`test` (655)/`build` OK.

## Catálogo/modal
Tabla densa, filtros en URL y modal; pestañas `rounded-full` en `catalogo.tsx`.

## Armador/visor
Espacios numerados, canvas con panel integrado, controles rectangulares; píldoras en `controles-vista-panel.tsx`. Prevalece AGENTS §3: sin vista 2D.

## Inicio
Titular izquierdo, registro clave–valor, índice numerado; píldoras y trío de tarjetas en `index.tsx`.

## L5 Compartida
Compartida sin reintento.
