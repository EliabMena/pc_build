/**
 * Selección coherente del visor (spec 4.6).
 *
 * El contenedor es la única fuente de verdad de la pieza elegida; la escena
 * guarda una base local para el teclado y el puntero. Esa base adopta solo las
 * selecciones aceptadas: en la vista de pieza sola no se acepta limpiar, porque
 * la escena seguiría mostrando una pieza sin un modo coherente. Así una tecla
 * posterior parte siempre de la pieza realmente visible.
 *
 * Módulo puro: no depende de `three` ni del DOM.
 */
import type { VistaMontaje } from './controles-vista'
import { avanzarSeleccion, type AccionSeleccion } from './seleccion-teclado'

/** Resultado de proponer una selección al contenedor. */
export interface PropuestaSeleccion {
  /** `false` si no hay que avisar: rechazada, repetida o sin cambio. */
  avisar: boolean
  /** Base vigente después de la propuesta. */
  seleccion: number | null
}

/** Control de la selección local de la escena. */
export interface SeleccionVisor {
  /** Base vigente para el teclado y el puntero. */
  actual: () => number | null
  /** Sincroniza la selección aceptada que llega del contenedor. */
  sincronizar: (componenteId: number | null) => void
  /** Selección tocada o informada; solo se adopta si el contenedor la acepta. */
  proponer: (vista: VistaMontaje, componenteId: number | null) => PropuestaSeleccion
  /** Selección que produce una tecla sobre las piezas colocadas. */
  teclear: (
    vista: VistaMontaje,
    componentes: readonly number[],
    accion: AccionSeleccion,
  ) => PropuestaSeleccion
}

/**
 * En pieza sola la escena no puede quedarse sin pieza: limpiar se rechaza.
 * Fuera de ese modo, tocar el fondo o Escape sí quitan la selección.
 */
export function aceptaSeleccion(vista: VistaMontaje, componenteId: number | null): boolean {
  return vista !== 'pieza' || componenteId !== null
}

/** Crea el control local con la selección ya aceptada por el contenedor. */
export function crearSeleccionVisor(inicial: number | null = null): SeleccionVisor {
  let actual = inicial

  const proponer = (
    vista: VistaMontaje,
    componenteId: number | null,
  ): PropuestaSeleccion => {
    // Rechazada o repetida: la base conserva la selección visible y no se avisa.
    if (!aceptaSeleccion(vista, componenteId) || componenteId === actual) {
      return { avisar: false, seleccion: actual }
    }
    actual = componenteId
    return { avisar: true, seleccion: actual }
  }

  return {
    actual: () => actual,
    sincronizar: (componenteId) => {
      actual = componenteId
    },
    proponer,
    teclear: (vista, componentes, accion) => {
      const paso = avanzarSeleccion(componentes, actual, accion)
      if (!paso.cambio) {
        return { avisar: false, seleccion: actual }
      }
      return proponer(vista, paso.seleccion)
    },
  }
}
