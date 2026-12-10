/**
 * Disposición del armador (spec 4.2).
 *
 * En escritorio la pantalla se reparte en tres columnas: la lista vertical de
 * espacios con el almacenamiento (30 %), el visor 3D con sus controles
 * (45 %) y el resumen con la compatibilidad (25 %). El lateral acompaña el
 * desplazamiento dentro de su propia columna: nunca se fija al borde de la
 * ventana ni cubre el visor. En pantallas estrechas las columnas se apilan en
 * el orden del documento (espacios, visor, resumen).
 */

/** Rejilla de escritorio: espacios 30 %, visor 45 %, lateral 25 %. */
export const claseArmador =
  'grid items-start gap-gutter-lg lg:grid-cols-[minmax(0,3fr)_minmax(0,4.5fr)_minmax(0,2.5fr)]'

/** Columna izquierda: espacios y almacenamiento en una lista vertical. */
export const claseColumnaEspacios = 'flex min-w-0 flex-col gap-gutter-lg'

/** Lista vertical compacta de espacios, también en escritorio. */
export const claseListaEspacios = 'flex flex-col gap-gutter-sm'

/** Columna central: el visor 3D y sus controles forman una sola superficie. */
export const claseVisorArmador = 'min-w-0'

/**
 * Columna derecha: resumen y compatibilidad fijos en su columna desde
 * escritorio. El desplazamiento se compensa con el alto de la cabecera.
 */
export const claseLateralArmador =
  'flex min-w-0 flex-col gap-gutter-lg lg:sticky lg:top-section'

/** Tarjeta del resumen, sin posicionamiento propio. */
export const claseResumenArmador =
  'rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md'

/** Clases que volverían a superponer el resumen al visor y sus controles. */
const CLASES_SUPERPUESTAS = [
  'fixed',
  'inset-x-0',
  'bottom-0',
  'z-10',
  'backdrop-blur',
  'bg-surface/95',
] as const

/** Detecta un resumen pegado a la ventana o con márgenes negativos. */
export function resumenSeSuperpone(clase: string): boolean {
  return clase
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .some(
      (token) =>
        token.startsWith('-mx-') ||
        CLASES_SUPERPUESTAS.includes(token as (typeof CLASES_SUPERPUESTAS)[number]),
    )
}
