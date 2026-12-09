/**
 * Atributos accesibles del contenedor del visor (spec 4.5).
 *
 * Módulo puro, sin `three` ni DOM. El contenedor recibe foco para que la
 * escena se pueda recorrer con el teclado y anuncia las instrucciones en un
 * texto solo para lectores de pantalla.
 */

/** Rol del contenedor: recibe las teclas de navegación del visor. */
export const ROL_VISOR = 'application' as const

/** Nombre accesible de la escena. */
export const ETIQUETA_VISOR = 'Vista 3D de la configuración'

/** Instrucciones de teclado que describen el contenedor. */
export const INSTRUCCIONES_VISOR =
  'Usa las flechas para recorrer las piezas del visor. Pulsa Inicio o Fin para ir a la primera o la última, y Escape para quitar la selección.'

/** Atributos del contenedor; `aria-describedby` apunta a las instrucciones. */
export interface AtributosVisor {
  role: typeof ROL_VISOR
  tabIndex: 0
  'aria-label': string
  'aria-describedby': string
}

export function atributosVisor(instruccionesId: string): AtributosVisor {
  return {
    role: ROL_VISOR,
    tabIndex: 0,
    'aria-label': ETIQUETA_VISOR,
    'aria-describedby': instruccionesId,
  }
}
