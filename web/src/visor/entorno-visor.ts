/**
 * Entorno de estudio del visor (spec 4.7).
 *
 * `PMREMGenerator.fromScene` devuelve un render target: la textura del entorno
 * vive dentro de ese target y `dispose()` del target libera también su textura.
 * Guardar solo la textura dejaba el target sin dueño y el visor filtraba una
 * asignación de GPU al desmontar. Este módulo conserva el target completo y lo
 * libera una sola vez, también si el desmontaje se repite tras una pérdida de
 * contexto.
 *
 * Solo se importa desde el cliente: depende de `three`.
 */
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

/** Render target que produce el generador de entorno. */
export interface ObjetivoEntorno {
  readonly texture: THREE.Texture
  dispose: () => void
}

/** Generador de entorno inyectable para probar el ciclo sin WebGL. */
export interface GeneradorEntorno {
  fromScene: (escena: THREE.Scene, sigma?: number) => ObjetivoEntorno
  dispose: () => void
}

/** Entorno listo para asignar a la escena. */
export interface EntornoEstudio {
  readonly textura: THREE.Texture
  /** Libera el render target completo una sola vez; repetir no hace nada. */
  liberar: () => void
}

/**
 * Crea el mapa de entorno de estudio y deja preparada su liberación.
 *
 * El generador se descarta en cuanto produce el target; el target se conserva
 * porque es el dueño de la textura que usa la escena. Si `fromScene` falla, el
 * generador se libera igualmente y el error sigue su curso.
 */
export function crearEntornoEstudio(
  crearGenerador: () => GeneradorEntorno,
): EntornoEstudio {
  const generador = crearGenerador()
  let objetivo: ObjetivoEntorno | null = null
  try {
    objetivo = generador.fromScene(new RoomEnvironment(), 0.04)
    return {
      textura: objetivo.texture,
      liberar: () => {
        const actual = objetivo
        objetivo = null
        actual?.dispose()
      },
    }
  } finally {
    generador.dispose()
  }
}
