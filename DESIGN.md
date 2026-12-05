---
name: "PC Builder — MiniMax Design System"
description: "Sistema de diseño monocromático de alto contraste con tipografía DM Sans, botones tipo píldora (rounded-full) y tarjetas vibrantes de 32px para PC Builder."
---

## Overview

**PC Builder** adopta el lenguaje visual **MiniMax**: una base monocromática nítida en blanco puro (`#FFFFFF`) y negro profundo (`#0A0A0A`) con énfasis tipográfico editorial en **DM Sans**, interrumpida únicamente por tarjetas de producto vibrantes (`brand-coral`, `brand-magenta`, `brand-blue`, `brand-purple`) con esquinas redondeadas de `32px` (`rounded-hero`), en contraste con tarjetas técnicas blancas de `16px` (`rounded-xl`) y bordes finos de `1px`.

Todos los botones, pestañas tipo píldora e insignias usan `rounded-full`. El modo oscuro conserva una superficie neutra profunda (`#0B0B0D`) con texto de alto contraste.

## Colors

Los colores de marca (`brand-coral`, `brand-magenta`, `brand-blue`, `brand-purple`) se reservan exclusivamente para tarjetas de exhibición de configuraciones destacadas e insignias de lanzamiento; las acciones principales usan `primary` (negro en modo claro, blanco en modo oscuro).

```yaml
colors:
  brand-coral: "#F25F3A"
  brand-magenta: "#A21CAF"
  brand-blue: "#1D4ED8"
  brand-purple: "#6D28D9"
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
    background: "#FFFFFF"
    on-background: "#0A0A0A"
    surface: "#FFFFFF"
    surface-dim: "#F4F4F5"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F7F7F8"
    surface-container: "#F1F2F4"
    surface-container-high: "#E4E4E7"
    surface-container-highest: "#D4D4D8"
    on-surface: "#0A0A0A"
    surface-variant: "#F4F4F5"
    on-surface-variant: "#52525B"
    outline: "#71717A"
    outline-variant: "#E4E4E7"
    inverse-surface: "#0A0A0A"
    inverse-on-surface: "#FFFFFF"
    inverse-primary: "#FFFFFF"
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
    outline: "#71717A"
    outline-variant: "#27272A"
    inverse-surface: "#F4F4F5"
    inverse-on-surface: "#0A0A0A"
    inverse-primary: "#0A0A0A"
```

## Typography

**DM Sans** es la única familia tipográfica de la interfaz, escalando desde titulares `display-lg` (`56px`, tracking `-1.5px`, leading `1.10`) hasta etiquetas técnicas de `12px`. Los datos numéricos (precios USD, vatios, FPS) usan `tabular-nums` con respaldo monoespaciado del sistema cuando aplica.

```yaml
typography:
  display-lg:
    fontFamily: "DM Sans"
    fontSize: 56px
    fontWeight: 600
    lineHeight: 62px
    letterSpacing: -1.5px
  display-lg-mobile:
    fontFamily: "DM Sans"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "DM Sans"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 48px
    letterSpacing: -1px
  headline-lg-mobile:
    fontFamily: "DM Sans"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "DM Sans"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -0.5px
  title-md:
    fontFamily: "DM Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "DM Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  label-lg:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "DM Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  mono-md:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "DM Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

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
```

## Elevation & Depth

Diseño predominantemente plano con bordes de `1px` (`outline-variant`). Las tarjetas de exhibición vibrantes obtienen profundidad mediante su color saturado y radio `hero` (`32px`).

## Shapes

Contraste intencional entre tarjetas vibrantes (`hero: 32px`), tarjetas blancas técnicas (`xl: 16px`), controles de formulario (`DEFAULT: 8px`) y botones/pestañas/insignias siempre en píldora (`full: 9999px`).

```yaml
rounded:
  xs: 4px
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 12px
  xl: 16px
  xxl: 20px
  xxxl: 24px
  hero: 32px
  full: 9999px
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

## Voice & Content Strategy

Tono técnico, seguro y directo en español. Cifras tabulares en USD, vatios y rangos de FPS con etiqueta **Estimado** siempre visible.

## Implementación de tokens (obligatorio)

Los tokens de arriba son la única fuente. Cómo se aplican en `web/`:

- **Color:** variables CSS semánticas (`--surface`, `--on-surface`, `--primary`, `--outline-variant`, …). Valores de `light` en `:root`, valores de `dark` bajo `.dark`. Tailwind las expone **sin prefijo**: `bg-surface`, `text-on-surface`, `border-outline-variant`.
- **Prohibido** el prefijo `light-` / `dark-` y los pares `dark:` para color. El cambio de tema ocurre solo en las variables.
- **Tema:** clase `dark` en `<html>`. Por defecto sigue la preferencia del sistema; la elección del usuario se guarda en el navegador.
- **Radios, espacios y tamaños de texto:** se mapean 1:1 a `rounded`, `spacing` y `fontSize` de Tailwind, con los nombres exactos de este archivo (`rounded-hero`, `p-gutter-md`, `text-body-sm`).
- **Prohibido** en componentes: hex, `px` y valores arbitrarios entre corchetes (`[1024px]`). Si falta un token, se agrega aquí primero.
- **Tipografía:** DM Sans variable. `tabular-nums` en precios, vatios y FPS.

## Iconografía

Material Symbols Outlined. Siempre con `aria-hidden="true"` y acompañado de texto. Íconos fijos:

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
| Tarjeta de pieza | `rounded-xl`, borde 1px `outline-variant`, fondo `surface-container-lowest`, padding `gutter-md`, botón "Agregar" en píldora |
| Tarjeta de exhibición | `rounded-hero`, fondo de color de marca. Solo en Inicio |
| Espacio del armador | Pieza elegida o "Elegir". Misma forma que tarjeta de pieza |
| Fila de compatibilidad | Borde + fondo + texto del par de colores de su gravedad. Ícono, etiqueta, explicación y piezas afectadas |
| Tarjeta de FPS | Rango, chip "Estimado", confianza, cuello de botella, barra de clasificación |
| Tabla comparativa | Hasta 3 configuraciones. Diferencias resaltadas |
| Panel de error | `rounded-xl`, borde `error`, fondo `error-container`, mensaje en español y acción de reintento |
| Botones, pestañas, insignias | Siempre `rounded-full`. Un solo botón primario por vista |
| Campos de formulario | `rounded` (DEFAULT, 8px) |

## Reglas de uso (dominio)

1. **La gravedad nunca va solo en color.** Siempre color + ícono + etiqueta.
2. **Mapa de gravedad:** error → `error`, advertencia → `warning`, información → `info`, no verificable → `unverified`.
3. **"No verificable" nunca parece "compatible".** Borde punteado, ícono `help`, sin verde ni check.
4. **FPS siempre como rango** (mín–máx), con el chip **"Estimado"** visible y la confianza (alta / media / baja). Nunca un número solo.
5. **Sin datos suficientes:** estado propio, sin barra ni número.
6. **Clasificación de FPS:** colores `error` / `warning` / `success` / `info`. La etiqueta y los umbrales vienen de la API. Los umbrales del mockup (30, 60, 120) son ilustrativos y no se copian al código.
7. **Nota fija en el panel de FPS:** "Los valores son aproximados y provienen de datasets públicos." Las fuentes se nombran solo como "dataset".
8. **Precio faltante:** se muestra "Sin precio", nunca `$0`.
9. **Colores de marca:** solo tarjetas de exhibición e insignias de lanzamiento. Nunca para estados ni acciones.

## Estados

Toda pantalla define tres: **cargando** (indicador visible), **vacío** (qué pasó y qué hacer) y **error** (panel de error, sin detalle técnico).

## Responsive

Puntos de quiebre de Tailwind por defecto (`sm`, `md`, `lg`). Contenedor `max-w-7xl` (1280px). En móvil usar `display-lg-mobile` y `headline-lg-mobile`. Escritorio y móvil, tema claro y oscuro, en todas las pantallas.

## Gráficas (dashboard)

Solo tokens: `primary`, `secondary`, `tertiary` y `surface-container-*`. Sin colores nuevos. Nunca depender solo del color: valor y etiqueta visibles.

## Visor 3D

Contenedor `rounded-xl` con borde 1px. Controles como píldoras con ícono y texto. Pieza con error resaltada con `error` y mensaje al tocarla. Fondo según el tema. Vista 2D alternativa si no hay soporte 3D.

## Accesibilidad

- Contraste AA como mínimo.
- Foco visible en todo control.
- Objetivos táctiles de al menos 44×44 px.
- Respetar `prefers-reduced-motion`.

## Referencia visual

`design/mockups/*.html`: siete pantallas de referencia (inicio, catálogo, armador, panel de FPS, comparar, dashboard, configuración compartida). Solo referencia. No se copian ni forman parte del producto: usan CDN y datos simulados.
