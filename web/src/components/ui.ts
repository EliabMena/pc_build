/** Clases compartidas de la interfaz (spec 3.1). */

/** Contenedor de página de 1280 px con márgenes del sistema de diseño. */
export const claseContenedor =
  'mx-auto w-full max-w-7xl px-gutter-md sm:px-gutter-lg lg:px-gutter-xl'

/** Botón principal: píldora, un solo uso por vista. */
export const claseBotonPrimario =
  'inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded-full bg-primary px-gutter-md py-gutter-sm text-label-lg text-on-primary transition-colors duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'

/** Botón secundario: píldora con borde. */
export const claseBotonSecundario =
  'inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded-full border border-outline-variant bg-surface-container-lowest px-gutter-md py-gutter-sm text-label-lg text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-50'

/** Acción principal sobre una superficie inversa. */
export const claseBotonInverso =
  'inline-flex min-h-11 w-fit items-center justify-center gap-gutter-sm rounded-full bg-inverse-primary px-gutter-md py-gutter-sm text-label-lg text-inverse-surface transition-colors duration-150 hover:opacity-90 focus-visible:outline-inverse-primary'

/** Enlace de navegación en píldora con objetivo táctil mínimo de 44 × 44 px. */
export const claseEnlaceNav =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-gutter-sm text-label-lg transition-colors duration-150'

/** Distribución de ficha: contenido amplio y columna lateral. */
export const claseFichaDetalle = 'grid gap-gutter-lg lg:grid-cols-3'

/** Tarjeta técnica del sistema de diseño. */
export const claseTarjeta =
  'rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md'

/** Insignia en forma de píldora. */
export const claseInsignia =
  'inline-flex items-center gap-gutter-xs rounded-full px-gutter-sm py-gutter-xs text-label-sm'
