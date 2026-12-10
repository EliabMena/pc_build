/**
 * Disposición del armador (spec 4.2).
 *
 * En escritorio la pantalla se reparte en tres columnas: la lista vertical de
 * espacios con el almacenamiento (30 %), el visor 3D con sus controles
 * (45 %) y el resumen con la compatibilidad (25 %). El lateral queda fijo en
 * su propia columna por debajo de la cabecera, con una altura máxima igual a
 * la ventana y desplazamiento interno: así un informe de compatibilidad
 * extenso se recorre dentro del panel sin tapar el visor ni recortarse. En
 * pantallas estrechas las columnas se apilan en el orden del documento
 * (espacios, visor, resumen) y el lateral vuelve al flujo.
 */

/**
 * En escritorio, el espacio restante se reparte con flex 6:9:5 (30/45/25 %),
 * después de descontar los dos gaps; solo usa tokens de Tailwind.
 */
export const claseArmador = 'flex flex-col items-stretch gap-gutter-lg lg:items-start lg:flex-row'

/** Columna izquierda: espacios y almacenamiento en una lista vertical (30 %). */
export const claseColumnaEspacios =
  'flex min-w-0 flex-col gap-gutter-lg lg:flex-6'

/** Lista vertical compacta de espacios, también en escritorio. */
export const claseListaEspacios = 'flex flex-col gap-gutter-sm'

/** Columna central: el visor 3D y sus controles forman una sola superficie (45 %). */
export const claseVisorArmador = 'min-w-0 lg:flex-9'

/**
 * Columna derecha: resumen y compatibilidad fijos en su columna (25 %) desde
 * escritorio. La altura máxima es la ventana y el desplazamiento interno
 * mantiene accesible un informe extenso; el relleno inferior iguala el
 * desplazamiento de la cabecera para que la última fila nunca quede cortada.
 */
export const claseLateralArmador =
  'flex min-w-0 flex-col gap-gutter-lg lg:flex-5 lg:sticky lg:top-section lg:max-h-screen lg:overflow-y-auto lg:pb-section'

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
