/**
 * Disposición del armador (spec 4.2).
 *
 * El resumen de la configuración no se fija al borde inferior de la ventana:
 * en pantallas estrechas queda al final del flujo y en pantallas anchas ocupa
 * su propia columna, así nunca cubre el visor ni sus controles.
 */

/** Contenido principal y resumen en columnas solo cuando hay ancho de sobra. */
export const claseArmadorConResumen =
  'grid items-start gap-gutter-lg xl:grid-cols-[minmax(0,1fr)_20rem]'

/**
 * Lista de componentes y visor 3D lado a lado desde escritorio.
 *
 * En móvil se apilan en el orden del documento, sin pestañas ni vistas
 * alternativas: el visor queda siempre presente.
 */
export const claseDisposicionArmador =
  'grid items-start gap-gutter-lg lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'

/** El visor acompaña el desplazamiento de la lista en pantallas anchas. */
export const claseVisorArmador = 'min-w-0 lg:sticky lg:top-20'

/** El resumen se fija dentro de su columna, no sobre el contenido. */
export const claseResumenArmador =
  'rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md xl:sticky xl:top-20'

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
