---
name: "PC Builder — Hoja de especificaciones"
description: "Datasheet industrial con el 3D como protagonista: retícula de celdas de 1px visible, titulares display enormes, datos en monoespaciada, chaflanes en lugar de radios, un solo acento coral y el render del PC como pieza central. Sin sombras, degradados ni píldoras en la interfaz."
---

## Overview

**PC Builder** parece una **hoja de especificaciones técnica**: papel cálido, tinta negra, líneas finas y datos. La estructura la dan la tipografía, las reglas de 1px y las columnas, no las tarjetas. El naranja es la marca y marca lo accionable.

## Dirección estética (obligatoria)

**Referencia:** datasheet industrial / ficha técnica de hardware. Denso, preciso, legible.

**Hacer**
- Estructurar con líneas: hairline 1px (`outline-variant`) y regla de 2px en tinta (`outline`) para énfasis y elemento activo.
- Datos en monoespaciada y tabulares: precios, vatios, FPS, medidas. Números alineados a la derecha, unidades en gris.
- Etiquetas en mayúsculas pequeñas con tracking, numeración (`01`, `02`…) para listas de espacios y categorías.
- Tablas densas en lugar de tarjetas cuando se comparan piezas.
- Layouts asimétricos: riel izquierdo estrecho y fijo (filtros, resumen, metadatos) + área de trabajo ancha.
- Selección = relleno de tinta invertido o subrayado de 2px.

**Prohibido**
- Píldoras (`rounded-full`) en botones, pestañas e insignias. Solo se permite para puntos indicadores.
- Radios grandes. Máximo 4px.
- Sombras, degradados, blur, transparencias decorativas.
- Cuadrículas bento, tres tarjetas iguales en fila, hero centrado, íconos dentro de círculos de color.
- Colores de marca distintos de `brand-orange`.
- Naranja para estados de compatibilidad, o como texto pequeño sobre papel (usar `accent-text`).
- Tarjetas flotantes anidadas dentro de tarjetas.
- Chips o globos para agrupar controles (ver Visor 3D).

### Ritmo de color

La página no es solo blanco y gris. Se alternan tres superficies:
- **Papel** (`surface`): base, aprox. 60 %.
- **Tinta** (`inverse-surface`): celdas de dato clave, vistas previas 3D y pie de página, aprox. 25 %.
- **Naranja** (`accent`): aprox. 15 %. Máximo 2 celdas de relleno naranja por vista (en Inicio: la celda hero 3D y la franja de categorías).

Reglas de texto: sobre naranja, siempre tinta (`on-accent`), nunca blanco. Naranja como texto sobre papel solo con `accent-text`. Sobre tinta se permite `brand-orange` (cifras grandes). Acciones principales: relleno `accent`.

### Evolución: el 3D es el protagonista

- **Retícula visible:** la página se compone de celdas separadas por hairlines de 1px (`outline-variant`), como papel milimetrado. La retícula es la estructura; no hay tarjetas flotantes.
- **El render manda:** en Inicio y Armador el PC en 3D ocupa la celda más grande. Puede desbordar la celda y cruzar las líneas de la retícula. El texto se acomoda a su alrededor.
- **Titular display:** `display-xl`, ancho y en mayúsculas, a ras de la retícula y recortado por su borde. Solo en el hero de Inicio y en cabeceras de sección grandes.
- **Chaflán, no radio:** el botón primario, la navegación activa y las celdas destacadas usan esquinas cortadas a 45° (`chamfer`), en una o dos esquinas opuestas.
- **Marcas de esquina:** cuadritos de 6px en `brand-orange` en las cuatro esquinas de la celda hero, y corchetes finos (`⌜ ⌝ ⌞ ⌟`) en las celdas que muestran un modelo 3D.
- **Celda oscura de pieza:** celda en `inverse-surface` con corchetes de esquina para la vista previa 3D de una pieza.
- **La interfaz sigue plana:** las excepciones a "sin sombras ni degradados" aplican solo dentro del canvas 3D (iluminación y materiales del render), nunca a la interfaz.
- **Información crítica nunca solo en 3D:** precio, compatibilidad y errores siempre tienen su versión en texto.

## Colors

El **naranja** es el color de marca y de acción: `accent` (relleno) y `brand-orange` (cifras sobre tinta). Se usa en botones primarios, celdas de acento, marcas de esquina, selección activa e indicador de datos. **Nunca** comunica estados de compatibilidad. Las superficies son papel (`surface`) y tinta (`inverse-surface`).

```yaml
colors:
  brand-orange: "#FF6A13"
  light:
    primary: "#0A0A0A"
    on-primary: "#FFFFFF"
    primary-container: "#18181B"
    on-primary-container: "#FFFFFF"
    secondary: "#1D4ED8"
    on-secondary: "#FFFFFF"
    secondary-container: "#DBEAFE"
    on-secondary-container: "#1E3A8A"
    tertiary: "#6D28D9"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#EDE9FE"
    on-tertiary-container: "#4C1D95"
    error: "#B91C1C"
    on-error: "#FFFFFF"
    error-container: "#FEE2E2"
    on-error-container: "#7F1D1D"
    success: "#15803D"
    on-success: "#FFFFFF"
    success-container: "#DCFCE7"
    on-success-container: "#14532D"
    warning: "#B45309"
    on-warning: "#FFFFFF"
    warning-container: "#FEF3C7"
    on-warning-container: "#78350F"
    info: "#1D4ED8"
    on-info: "#FFFFFF"
    info-container: "#DBEAFE"
    on-info-container: "#1E3A8A"
    unverified: "#52525B"
    on-unverified: "#FFFFFF"
    unverified-container: "#F4F4F5"
    on-unverified-container: "#27272A"
    background: "#F4F3EE"
    on-background: "#0A0A0A"
    surface: "#F4F3EE"
    surface-dim: "#EAE8E0"
    surface-bright: "#FBFAF7"
    surface-container-lowest: "#FBFAF7"
    surface-container-low: "#EFEDE6"
    surface-container: "#E8E6DE"
    surface-container-high: "#DDDAD0"
    surface-container-highest: "#CFCBBF"
    on-surface: "#0A0A0A"
    surface-variant: "#EAE8E0"
    on-surface-variant: "#5C5A52"
    outline: "#0A0A0A"
    outline-variant: "#CFCBBF"
    inverse-surface: "#0A0A0A"
    inverse-on-surface: "#FFFFFF"
    inverse-primary: "#FFFFFF"
    accent: "#FF6A13"
    on-accent: "#0A0A0A"
    accent-container: "#FFE3D1"
    on-accent-container: "#7A2305"
    accent-text: "#B93A0A"
  dark:
    primary: "#FFFFFF"
    on-primary: "#0A0A0A"
    primary-container: "#E4E4E7"
    on-primary-container: "#0A0A0A"
    secondary: "#93C5FD"
    on-secondary: "#1E3A8A"
    secondary-container: "#1E3A8A"
    on-secondary-container: "#DBEAFE"
    tertiary: "#C4B5FD"
    on-tertiary: "#4C1D95"
    tertiary-container: "#4C1D95"
    on-tertiary-container: "#EDE9FE"
    error: "#FCA5A5"
    on-error: "#7F1D1D"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
    success: "#86EFAC"
    on-success: "#14532D"
    success-container: "#14532D"
    on-success-container: "#DCFCE7"
    warning: "#FCD34D"
    on-warning: "#78350F"
    warning-container: "#78350F"
    on-warning-container: "#FEF3C7"
    info: "#93C5FD"
    on-info: "#1E3A8A"
    info-container: "#1E3A8A"
    on-info-container: "#DBEAFE"
    unverified: "#A1A1AA"
    on-unverified: "#18181B"
    unverified-container: "#27272A"
    on-unverified-container: "#F4F4F5"
    background: "#0B0B0D"
    on-background: "#F4F4F5"
    surface: "#0B0B0D"
    surface-dim: "#09090B"
    surface-bright: "#27272A"
    surface-container-lowest: "#09090B"
    surface-container-low: "#141417"
    surface-container: "#18181B"
    surface-container-high: "#27272A"
    surface-container-highest: "#3F3F46"
    on-surface: "#F4F4F5"
    surface-variant: "#18181B"
    on-surface-variant: "#A1A1AA"
    outline: "#F4F4F5"
    outline-variant: "#27272A"
    inverse-surface: "#F4F4F5"
    inverse-on-surface: "#0A0A0A"
    inverse-primary: "#0A0A0A"
    accent: "#FF7A2B"
    on-accent: "#0A0A0A"
    accent-container: "#4A1A06"
    on-accent-container: "#FFD9C2"
    accent-text: "#FF9A5C"
```

## Typography

Tres voces de una misma superfamilia: **IBM Plex Sans Condensed** para titulares y etiquetas, **IBM Plex Sans** para lectura y **IBM Plex Mono** para todo dato técnico (precios USD, vatios, FPS, medidas, SKU). `label-*` va en **mayúsculas** con tracking. Cifras siempre `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "IBM Plex Sans Condensed"
    fontSize: 56px
    fontWeight: 600
    lineHeight: 62px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "IBM Plex Sans Condensed"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "IBM Plex Sans Condensed"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 48px
    letterSpacing: -0.5px
  headline-lg-mobile:
    fontFamily: "IBM Plex Sans Condensed"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "IBM Plex Sans Condensed"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -0.5px
  title-md:
    fontFamily: "IBM Plex Sans Condensed"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "IBM Plex Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "IBM Plex Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  label-lg:
    fontFamily: "IBM Plex Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "IBM Plex Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.8px
  label-xs:
    fontFamily: "IBM Plex Sans"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.8px
  mono-md:
    fontFamily: "IBM Plex Mono"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "IBM Plex Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  display-xl:
    fontFamily: "Chakra Petch"
    fontSize: 120px
    fontWeight: 700
    lineHeight: 108px
    letterSpacing: -2px
  display-xl-mobile:
    fontFamily: "Chakra Petch"
    fontSize: 44px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -1px
```

**Display:** `display-xl` usa **Chakra Petch** (Google Fonts, con respaldo del sistema), siempre en mayúsculas. Es la única fuente fuera de IBM Plex y solo para titulares enormes. Sus cortes angulares acompañan al chaflán. Comprobar a ojo cómo se ve antes de fijarla.

## Layout & Spacing

Cuadrícula de `1280px` de ancho máximo con medianiles de `32px` en escritorio y escala base de `4px` (`8px` incremento principal).

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 64px
  page-margin: 32px
  rail-espacios: 340px
  rail-controles: 220px
  fila-espacio: 56px
```

El **armador** usa un ancho extendido de `1440px` (`container-armador`). El visor central conserva al menos el 60 % del ancho disponible cuando el espacio lo permite; las tres columnas permanecen visibles aunque los raíles fijos reduzcan esa proporción en ventanas más estrechas.

## Elevation & Depth

Plano total. Sin sombras ni degradados. La jerarquía se logra con líneas: 1px `outline-variant` para separar, 2px `outline` (tinta) para énfasis, elemento activo o cabecera de tabla.

## Shapes

Esquinas casi rectas. `DEFAULT` y superiores van de 2px a 4px; `full` solo para puntos indicadores. Botones, pestañas e insignias son rectángulos (`rounded`), no píldoras.

```yaml
rounded:
  xs: 0px
  sm: 0px
  DEFAULT: 2px
  md: 2px
  lg: 2px
  xl: 2px
  xxl: 4px
  xxxl: 4px
  hero: 4px
  full: 9999px
```

**Chaflán:** corte de esquina a 45°, definido por tokens. Se aplica con `clip-path` en 1 o 2 esquinas opuestas del botón primario, la navegación activa y las celdas destacadas. El borde de 1px se dibuja con un elemento auxiliar para que no se corte en la esquina; si no queda limpio, usar esquina recta. Nunca combinar chaflán y radio en el mismo elemento.

```yaml
chamfer:
  sm: 6px
  md: 10px
```

## Motion & Micro-interaction

Transiciones rápidas y sobrias (`150ms` para cambios de estado, `200ms` para entrada de paneles).

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

**Ensamble por scroll (solo Inicio):** el PC del hero se ensambla al desplazarse la página (reutiliza la animación de montaje de 4.4, ligada al progreso del scroll). Con `prefers-reduced-motion`, se muestra el estado final sin animación. En el armador el montaje sigue ligado a agregar y quitar piezas, no al scroll.

## Voice & Content Strategy

Tono técnico, seguro y directo en español. Cifras tabulares en USD, vatios y rangos de FPS con etiqueta **Estimado** siempre visible. Etiquetas cortas. Sin signos de exclamación ni frases de marketing.

## Implementación de tokens (obligatorio)

Los tokens de arriba son la única fuente. Cómo se aplican en `web/`:

- **Color:** variables CSS semánticas (`--surface`, `--on-surface`, `--primary`, `--outline-variant`, …). Valores de `light` en `:root`, valores de `dark` bajo `.dark`. Tailwind las expone **sin prefijo**: `bg-surface`, `text-on-surface`, `border-outline-variant`.
- **Prohibido** el prefijo `light-` / `dark-` y los pares `dark:` para color. El cambio de tema ocurre solo en las variables.
- **Tema:** clase `dark` en `<html>`. Por defecto sigue la preferencia del sistema; la elección del usuario se guarda en el navegador.
- **Radios, espacios y tamaños de texto:** se mapean 1:1 a `rounded`, `spacing` y `fontSize` de Tailwind, con los nombres exactos de este archivo (`rounded-hero`, `p-gutter-md`, `text-body-sm`).
- **Prohibido** en componentes: hex, `px` y valores arbitrarios entre corchetes (`[1024px]`). Si falta un token, se agrega aquí primero.
- **Tipografía:** IBM Plex Sans Condensed, IBM Plex Sans e IBM Plex Mono (Google Fonts, con respaldo del sistema). `tabular-nums` en precios, vatios y FPS.

## Iconografía

Material Symbols Outlined, peso 300, tamaño 18px. Siempre con `aria-hidden="true"` y acompañado de texto. En las filas densas del armador el estado puede ir solo con ícono, siempre con `title` y `aria-label`; la etiqueta visible acompaña en el panel de mensajes y en el resumen. Íconos fijos:

| Significado | Ícono |
| :--- | :--- |
| Error | `error` |
| Advertencia | `warning` |
| Información | `info` |
| No verificable | `help` |
| Compatible | `check_circle` |
| Incompleta | `pending` |
| FPS injugable / jugable / fluido / alta tasa | `block` / `warning` / `check_circle` / `bolt` |
| CPU, Placa, RAM, GPU | `memory`, `developer_board`, `sd_storage`, `videogame_asset` |
| Cooler, Fuente, Gabinete, SSD | `mode_fan`, `bolt`, `desktop_tower`, `hard_drive` |
| Visor: captura, cables, despiece | `photo_camera`, `cable`, `layers` |

## Componentes

| Componente | Forma |
| :--- | :--- |
| Fila de pieza (catálogo, modal) | Fila de tabla con hairline inferior. Nombre y marca, especificaciones clave en mono, precio a la derecha, indicador de datos. Hover = relleno tinta con texto invertido. Sin tarjeta |
| Indicador de datos | Segmentos cuadrados de 6px, uno por campo requerido, más "N/M" en mono. Segmento lleno = dato presente |
| Espacio del armador | Fila numerada (`01 PROCESADOR`) con pieza elegida o "Elegir", precio y estado de compatibilidad a la derecha |
| Fila de compatibilidad | Borde izquierdo de 2px + fondo del par de colores de su gravedad. Ícono, etiqueta, explicación y piezas afectadas |
| Tarjeta de FPS | Cabecera con regla de 2px. Rango en mono grande, chip "Estimado", confianza, cuello de botella, barra de clasificación segmentada |
| Tabla comparativa | Hasta 3 configuraciones en columnas. Diferencias resaltadas con regla de 2px |
| Panel de error | Borde `error` de 1px y borde izquierdo de 2px, fondo `error-container`, mensaje en español y acción de reintento |
| Botón primario | Rectángulo con relleno `accent`, texto `on-accent`, chaflán `chamfer-sm`. Uno por vista |
| Botón secundario | Rectángulo `rounded`, borde 1px `outline`, sin relleno |
| Pestañas | Texto con subrayado de 2px en la activa. Sin fondo |
| Insignias y etiquetas | Rectángulo `rounded` con borde 1px, texto mono en mayúsculas de 11px |
| Campos de formulario | `rounded`, borde 1px, fondo `surface-container-lowest`, foco con borde 2px `outline` |
| Celda de retícula | Contenedor con borde hairline 1px, sin radio ni sombra. Hijas directas de la retícula de 12 columnas |
| Celda hero 3D | Celda grande de fondo `accent` con marcas de esquina en tinta. El PC 3D va encima y puede desbordar sus bordes |
| Celda oscura de pieza | Fondo `inverse-surface`, corchetes de esquina en `inverse-on-surface`. Muestra un modelo 3D. Sin modelo (`model_key` nulo): ícono de la categoría |
| Navegación | Cada enlace en su celda con divisor vertical hairline. La activa lleva chaflán y relleno `primary` |
| Franja de categorías | Fila de celdas iguales de fondo `accent` (una por categoría): número, nombre y conteo en mono, texto `on-accent`, divisores en tinta. Cada celda es un enlace al catálogo |
| Celda de dato clave | Fondo `inverse-surface`, cifra en `brand-orange` mono grande, etiqueta en `inverse-on-surface`. Para TOTAL, consumo y el FPS destacado |


## Layouts (asimétricos)

- **Estructura general:** riel izquierdo fijo de 240–280px (filtros, resumen o metadatos) + área de trabajo ancha. Cabeceras de sección con regla de 2px y número (`01 — Procesador`).
- **Inicio (retícula con 3D protagonista):** barra de navegación en celdas. Fila 1: titular `display-xl` a todo el ancho, recortado por el borde de la retícula. Fila 2: celda izquierda estrecha (descripción corta y botón primario con chaflán), celda central grande de fondo naranja (`accent`) con el PC 3D encima, que se ensambla al hacer scroll, y celda derecha oscura con la vista previa de una pieza y su registro clave–valor en mono (piezas, categorías, fecha del dato más reciente, estado del servicio). Fila 3: franja de categorías con conteo. Debajo, los accesos a FPS, Comparar y Dashboard y la explicación de los 4 niveles de compatibilidad y de los FPS estimados.
- **Catálogo:** riel de filtros a la izquierda (búsqueda, marca, precio mín–máx, solo con precio, solo datos completos). Los filtros cambian la lista al instante y se reflejan en la URL; sin botón "Aplicar". A la derecha, tabla densa con orden por columna. Orden por defecto: datos completos.
- **Vista previa en catálogo:** en el riel, una celda oscura con el modelo 3D de la pieza seleccionada o bajo el cursor (un solo canvas compartido). Sin `model_key`: ícono de la categoría.
- **Modal "Cambiar pieza":** la misma tabla con filtros arriba en una sola fila. Insignia "N de M datos".
- **Armador:** espacios y visor 3D en retícula de líneas de 1 px, con el panel de controles del visor. Debajo de los espacios, resumen TOTAL/consumo/compatibilidad sobre tinta con cifras naranja y estados con icono y texto; nunca fijo ni superpuesto. En móvil: visor, espacios con resumen y controles.
- **Panel de FPS, Comparar y Dashboard:** misma estructura de riel + área de trabajo. Tablas y rangos en mono en lugar de tarjetas.
- **Color por pantalla:** Armador: TOTAL y consumo como celdas de dato clave (tinta + cifra naranja). Panel de FPS: el rango principal como celda de dato clave. Comparar: la configuración elegida con encabezado `accent`. Catálogo: filas sobre papel; la fila activa en tinta invertida.

## Reglas de uso (dominio)

1. **La gravedad nunca va solo en color.** Siempre color + ícono + etiqueta.
2. **Mapa de gravedad:** error → `error`, advertencia → `warning`, información → `info`, no verificable → `unverified`.
3. **"No verificable" nunca parece "compatible".** Borde punteado, ícono `help`, sin verde ni check.
4. **FPS siempre como rango** (mín–máx), con el chip **"Estimado"** visible y la confianza (alta / media / baja). Nunca un número solo.
5. **Sin datos suficientes:** estado propio, sin barra ni número.
6. **Clasificación de FPS:** colores `error` / `warning` / `success` / `info`. La etiqueta y los umbrales vienen de la API. Los umbrales del mockup (30, 60, 120) son ilustrativos y no se copian al código.
7. **Nota fija en el panel de FPS:** "Los valores son aproximados y provienen de datasets públicos." Las fuentes se nombran solo como "dataset".
8. **Precio faltante:** se muestra "Sin precio", nunca `$0`.
9. **Naranja:** marca y acción. Nunca estados de compatibilidad. Texto sobre naranja siempre `on-accent`. Texto naranja sobre papel solo con `accent-text`. Máximo 2 celdas de relleno naranja por vista.
10. **Un solo canvas WebGL por pantalla.** Las vistas previas reutilizan el mismo contexto; nunca un canvas por fila.
11. **El 3D es representativo:** vale lo de `AGENTS.md` §3.5. Un render bonito no implica compatibilidad. El estado sale de la API.


## Estados

Toda pantalla define tres: **cargando** (indicador visible), **vacío** (qué pasó y qué hacer) y **error** (panel de error, sin detalle técnico).

## Responsive

Puntos de quiebre de Tailwind por defecto (`sm`, `md`, `lg`). Contenedor `max-w-7xl` (1280px). En móvil, el riel izquierdo pasa arriba y se pliega en secciones; las tablas conservan sus columnas con desplazamiento horizontal dentro de su contenedor. En móvil usar `display-lg-mobile` y `headline-lg-mobile`. Escritorio y móvil, tema claro y oscuro, en todas las pantallas.

La retícula pasa a una columna de celdas. `display-xl-mobile` en el hero. El render va primero y la calidad adaptable (4.7) baja sombras y detalle en móviles. Sin ensamble por scroll en pantallas táctiles de gama baja.

## Gráficas (dashboard)

La serie principal va en `accent`; el resto en neutros. Solo tokens: `primary`, `secondary`, `tertiary` y `surface-container-*`. Sin colores nuevos. Nunca depender solo del color: valor y etiqueta visibles.

## Visor 3D

Siempre visible en el armador. Canvas con borde 1px. Controles en un **panel integrado** junto al canvas, en secciones tituladas con regla de 2px: Cámara, Modo, Capas, Acciones. Opciones como lista de filas o grupos segmentados rectangulares; la activa va con relleno de tinta. Casillas de verificación para las capas. **Sin chips, globos, popovers ni píldoras.** En móvil, las secciones se pliegan en línea bajo el canvas. Pieza con error resaltada con `error` y mensaje al tocarla. Fondo según el tema. Vista 2D alternativa si no hay soporte 3D.

En Inicio, el canvas es transparente y se integra a la retícula, con iluminación suave. Pausa cuando no es visible. Sin AR por ahora.

## Accesibilidad

- Contraste AA como mínimo.
- Foco visible en todo control.
- Objetivos táctiles de al menos 44×44 px.
- Respetar `prefers-reduced-motion`.

- El render decorativo de Inicio lleva `aria-hidden`. Su información (qué es, qué piezas incluye) está en texto.
- Titulares `display-xl` mantienen contraste AA y no se usan para datos.
- Respetar `prefers-reduced-motion` en el ensamble por scroll.
- Contraste mínimo AA: texto de tinta sobre `accent`; `accent-text` sobre papel; `brand-orange` solo sobre tinta.

## Referencia visual

`design/mockups/*.html`: siete pantallas. **Solo referencia de estructura y funciones**, no de estilo. Si algo contradice este archivo, manda este archivo. Usan CDN y datos simulados.
