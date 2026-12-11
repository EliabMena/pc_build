# Revisión UI

Base: `origin/main` 3904fa7. L0, L1 Dashboard y L2 FPS aplicados; catálogo/modal, L3–L5 pendientes.

## L0 — Base (hecho)
IBM Plex local (Sans, Condensed, Mono), radios 0–2 px, controles rectangulares, sin sombras, degradados, blur ni brand-magenta/blue/purple. Foco global 2 px; objetivos de 44 px; deshabilitados legibles. Carga, vacío y error en español con reintento.

## L1 — Dashboard (hecho)
Registro horizontal bajo cabecera compacta con consultas y cobertura de la API. Encabezados `title-md`; paneles `surface-container-lowest` con reglas de 2 px; vacíos por gráfica; vacío global solo si todo está vacío. Errores primero, luego gráficas, piezas y juegos. Cifras mono tabulares; sin tarjetas anidadas ni cifras inventadas. Solo tokens.

Criterios:
1. Con piezas y errores y gráficas vacías, cada vacío nombra su métrica; con todo vacío, el global. Pruebas simuladas, sin BD.
2. Datos, carga y error conservan valores, notas, español y reintento; gráficas con lista accesible; sin datos personales.
3. En 390 y 1440 px, claro y oscuro: sin desbordamiento, registro adaptable, foco visible; `bun run typecheck`, `bun test` y `bun run build` verdes.

Reproducción sin BD: `bun web/scripts/mock-api-dashboard.ts --port 8082 --mode data|parcial|vacio`; `API_URL=http://localhost:8082 bunx vite dev --port 3101`; abrir `/dashboard` con `playwright-cli -s=l1`.

No sustituye al L1 de contrato.

## L1 contrato — API completitud (pendiente)
Campos desconocidos, presencia, total, filtro y orden antes de paginar. Requiere aprobación del contrato.

## L2 — FPS (hecho)
Riel `01 Configuración`/`02 Juegos` y área `03 Resultados` en filas densas. Una acción principal: completar CPU/GPU en el armador; con ambas, agregar juego; con juegos, solo lectura. El formulario se habilita al tener CPU y GPU. Resultados con rango mono, Estimado, confianza, clasificación y mensajes de la API; sin datos suficientes no hay cifra ni barra. Nota de dataset fija. El aviso de faltantes perdió enlaces duplicados.

Archivos: `web/src/routes/fps.tsx`, `web/src/components/fps-panel.tsx`, `aviso-piezas-faltantes.tsx`, `web/src/lib/fps.ts`, `web/src/styles.css`, `web/scripts/mock-api-fps.ts`.

Criterios: 1. Sin CPU o GPU la acción principal es completar en el armador; con piezas y sin juegos, agregar juego. 2. Rango, Estimado, confianza, clasificación, nota y mensajes del backend se conservan; sin datos suficientes no hay cifra ni barra. 3. En 390 y 1440, claro y oscuro: sin desbordamiento, foco global y objetivos táctiles; `bun run typecheck`, `bun test` (642) y `bun run build` verdes.

Reproducción sin BD: `bun web/scripts/mock-api-fps.ts --port 8083 --mode data|sin-datos|error`; `API_URL=http://localhost:8083 bunx vite dev --port 3102`; `playwright-cli -s=l2 open http://localhost:3102/fps`. El campo libre no descubre el catálogo de juegos: falta un endpoint.

## Catálogo/modal (pendiente)
Tabla densa, filtros en URL y modal; pestañas `rounded-full` en `catalogo.tsx`.

## L3 — Armador/visor (pendiente)
Espacios numerados, canvas con panel integrado, controles rectangulares; píldoras en `controles-vista-panel.tsx`. Prevalece AGENTS §3: sin vista 2D.

## L4 — Inicio (pendiente)
Titular izquierdo, registro clave–valor, índice numerado; píldoras y trío de tarjetas en `index.tsx`.

## L5 — Comparar/compartida (pendiente)
Riel y tablas; píldoras en `comparar.tsx`; compartida sin reintento.

## Siguiente
L3 o catálogo/modal. L0: 578; L2: 642 y capturas 1440/390 en ambos temas.
