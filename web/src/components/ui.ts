/** Clases compartidas de la interfaz (spec 3.1). */

/** Contenedor de página de 1280 px con márgenes del sistema de diseño. */
export const claseContenedor =
  'mx-auto w-full max-w-7xl px-gutter-md sm:px-gutter-lg lg:px-gutter-xl'

/** Botón principal: píldora, un solo uso por vista. */
export const claseBotonPrimario =
  'inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded-full bg-primary px-gutter-lg py-gutter-sm text-label-lg text-on-primary transition-colors duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'

/** Botón secundario: píldora con borde. */
export const claseBotonSecundario =
  'inline-flex min-h-11 items-center justify-center gap-gutter-sm rounded-full border border-outline-variant bg-surface-container-lowest px-gutter-lg py-gutter-sm text-label-lg text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-50'

/** Tarjeta técnica del sistema de diseño. */
export const claseTarjeta =
  'rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md'

/** Insignia en forma de píldora. */
export const claseInsignia =
  'inline-flex items-center gap-gutter-xs rounded-full px-gutter-sm py-gutter-xs text-label-sm'
