/**
 * Disposición del armador (ui/l3).
 *
 * Tres columnas en escritorio: espacios (340px) con el resumen debajo, visor
 * flexible al centro y panel de controles (220px). El visor nunca se oculta y
 * el resumen no se fija al borde inferior de la ventana.
 */

/** Ancho extendido del armador, sin superar el contenedor del sistema. */
export const claseArmadorAncho = 'armador-ancho'

/** Rejilla de tres columnas; en móvil ordena visor, espacios y controles. */
export const claseRejillaArmador = 'armador-grilla'

/** Columna de espacios y total. */
export const claseColumnaEspacios = 'armador-espacios'

/** Columna flexible del visor 3D, siempre presente. */
export const claseColumnaVisor = 'armador-visor'

/** Columna del panel de controles, plegable en móvil. */
export const claseColumnaControles = 'armador-controles'

/** Resumen bajo la tabla: regla de 2px, nunca fijo ni superpuesto. */
export const claseResumenArmador = 'mt-gutter-lg border-t-2 border-outline pt-gutter-sm'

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
