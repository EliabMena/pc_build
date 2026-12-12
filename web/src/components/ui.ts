/** Clases compartidas de la interfaz (spec 3.1). */

/** Contenedor de página de 1280 px con márgenes del sistema de diseño. */
export const claseContenedor =
  'mx-auto w-full max-w-7xl px-gutter-md sm:px-gutter-lg lg:px-gutter-xl'

/** Botón principal: rectángulo, un solo uso por vista. */
export const claseBotonPrimario =
  'inline-flex min-h-11 items-center justify-center gap-gutter-sm chamfer-sm bg-accent px-gutter-md py-gutter-sm text-label-lg text-on-accent transition-colors duration-150 hover:bg-accent-container hover:text-on-accent-container disabled:cursor-not-allowed disabled:bg-surface-container-high disabled:text-on-surface-variant disabled:opacity-100'

/** Botón secundario: rectángulo con borde de tinta y sin relleno. */
export const claseBotonSecundario =
  'inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded border border-outline bg-transparent px-gutter-md py-gutter-sm text-label-lg text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:border-outline-variant disabled:text-on-surface-variant disabled:opacity-100'

/** Enlace secundario compacto, con subrayado y objetivo táctil de 44 px. */
export const claseEnlaceSecundario =
  'inline-flex min-h-11 w-fit items-center gap-gutter-xs text-label-lg text-on-surface underline decoration-outline-variant underline-offset-4 transition-colors duration-150 hover:decoration-primary'

/** Acción principal sobre una superficie inversa. */
export const claseBotonInverso =
  'inline-flex min-h-11 w-fit items-center justify-center gap-gutter-sm rounded bg-inverse-primary px-gutter-md py-gutter-sm text-label-lg text-inverse-surface transition-colors duration-150 hover:opacity-90 focus-visible:outline-inverse-primary'

/** Pestaña de navegación rectangular con subrayado de 2 px en la activa. */
export const claseEnlaceNav =
  'inline-flex min-h-11 min-w-11 items-center justify-center px-gutter-sm text-label-lg transition-colors duration-150'

/** Distribución de ficha: contenido amplio y columna lateral. */
export const claseFichaDetalle = 'grid gap-gutter-lg lg:grid-cols-3'

/** Superficie técnica del sistema de diseño. */
export const claseTarjeta =
  'rounded border border-outline-variant bg-surface-container-lowest p-gutter-md'

/** Insignia rectangular con borde y etiqueta mono en mayúsculas. */
export const claseInsignia =
  'inline-flex items-center gap-gutter-xs rounded border border-outline-variant px-gutter-sm py-gutter-xs font-mono text-label-sm uppercase'
