/**
 * Disposición del armador (spec 4.2).
 *
 * En escritorio la pantalla se reparte en tres columnas: la lista vertical de
 * espacios con el almacenamiento (30 %), el visor 3D con sus controles
 * (45 %) y el resumen con la compatibilidad (25 %). Las columnas viven en el
 * flujo del documento: el lateral nunca se fija a la ventana, así que un
 * informe de compatibilidad extenso se alcanza desplazando la página y jamás
 * queda recortado. En pantallas estrechas las columnas se apilan en el orden
 * del documento (espacios, visor, resumen).
 */

/**
 * Rejilla de escritorio de 20 columnas: espacios 6 (30 %), visor 9 (45 %) y
 * lateral 5 (25 %), solo con tokens de Tailwind.
 */
export const claseArmador = 'grid items-start gap-gutter-lg lg:grid-cols-20'

/** Columna izquierda: espacios y almacenamiento en una lista vertical (30 %). */
export const claseColumnaEspacios =
  'flex min-w-0 flex-col gap-gutter-lg lg:col-span-6'

/** Lista vertical compacta de espacios, también en escritorio. */
export const claseListaEspacios = 'flex flex-col gap-gutter-sm'

/** Columna central: el visor 3D y sus controles forman una sola superficie (45 %). */
export const claseVisorArmador = 'min-w-0 lg:col-span-9'

/**
 * Columna derecha: resumen y compatibilidad en su columna (25 %), sin altura
 * máxima. Sigue el desplazamiento de la página para no ocultar compatibilidad.
 */
export const claseLateralArmador =
  'flex min-w-0 flex-col gap-gutter-lg lg:col-span-5'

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
