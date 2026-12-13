/**
 * Disposición del armador (ui/l3).
 *
 * Tres columnas en escritorio: espacios (340px) con el resumen debajo, visor
 * flexible al centro y panel de controles (220px). El visor nunca se oculta y
 * el resumen no se fija al borde inferior de la ventana.
 */

/** Corte único: en escritorio siempre se muestran las tres columnas. */
export const CORTE_TRES_COLUMNAS_REM = 64

/** Ancho extendido y raíles que usa la rejilla. */
const ANCHO_ARMADOR_PX = 1440
const MARGEN_ARMADOR_PX = 16
const RAIL_ESPACIOS_PX = 340
const RAIL_CONTROLES_PX = 220

/** Ancho extendido del armador, sin superar el contenedor del sistema. */
export const claseArmadorAncho = 'armador-ancho'

/**
 * Proporción del visor entre los raíles fijos.
 *
 * La proporción es informativa: los raíles fijos impiden llegar al 60 % antes
 * de 1400px. Las tres columnas siguen visibles desde el corte de escritorio.
 */
export function visorProporcion(anchoVista: number): number {
  const ancho = Math.min(Math.max(anchoVista, 0), ANCHO_ARMADOR_PX)
  const contenido = ancho - MARGEN_ARMADOR_PX * 2
  if (contenido <= 0) {
    return 0
  }
  return (contenido - RAIL_ESPACIOS_PX - RAIL_CONTROLES_PX) / contenido
}

/** `true` cuando el ancho de vista alcanza el corte de tres columnas. */
export function tresColumnasPara(anchoVista: number): boolean {
  return anchoVista >= CORTE_TRES_COLUMNAS_REM * 16
}

/** Rejilla de tres columnas; en móvil ordena visor, espacios y controles. */
export const claseRejillaArmador = 'armador-grilla border border-outline'

/** Columna de espacios y total. */
export const claseColumnaEspacios = 'armador-espacios min-w-0 bg-surface p-gutter-sm lg:border-r lg:border-outline'

/** Columna flexible del visor 3D, siempre presente. */
export const claseColumnaVisor = 'armador-visor'

/** Columna del panel de controles, plegable en móvil. */
export const claseColumnaControles = 'armador-controles'

/** Resumen bajo la tabla: superficie de tinta, nunca fijo ni superpuesto. */
export const claseResumenArmador = 'mt-gutter-md border border-t-2 border-outline bg-inverse-surface p-gutter-sm text-inverse-on-surface'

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
