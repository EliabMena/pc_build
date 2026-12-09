/**
 * Carga concurrente de los modelos del visor (spec 4.3).
 *
 * Sin `three` ni DOM: recibe cómo cargar y cómo liberar, así las pruebas pueden
 * cubrir los fallos y las carreras con cargadores falsos. Garantiza dos cosas:
 *
 * - Si una pieza falla, las que ya se habían cargado se liberan y nada llega a
 *   la escena; se avisa una sola vez.
 * - Si la carga se cancela (desmontaje o nueva configuración), los modelos se
 *   liberan cuando terminan, incluidas las cargas que resuelven más tarde.
 *
 * Cada modelo se libera como máximo una vez: tras montarlo, la escena es su
 * dueña y `cancelar` ya no lo toca.
 */
import type { Object3D } from 'three'
import type { PiezaEnVisor } from './configuracion'
import type { ClaveModelo } from './registro'

/** Modelo cargado junto con la pieza que representa. */
export interface ModeloCargado {
  pieza: PiezaEnVisor
  modelo: Object3D
}

/** Qué cargar, cómo cargarlo y qué hacer al terminar. */
export interface CargaModelosEntrada {
  piezas: readonly PiezaEnVisor[]
  cargar: (clave: ClaveModelo) => Promise<Object3D>
  liberar: (objeto: Object3D) => void
  /** Recibe los modelos ya completos; no se llama si falla o se cancela. */
  montar: (cargados: readonly ModeloCargado[]) => void
  /**
   * La carga falló: recibe las piezas cuyo modelo falló o no se pudieron
   * montar. Se avisa una sola vez por carga, para que el llamador decida si el
   * fallo sigue siendo vigente.
   */
  alFallar: (fallidas: readonly PiezaEnVisor[]) => void
  /**
   * Se llama una sola vez por pieza cuando su petición termina, con éxito o con
   * error. Permite al llamador conservar la identidad mientras sigue en curso y
   * liberarla recién cuando ya no hay nada pendiente.
   */
  alTerminar?: (pieza: PiezaEnVisor) => void
}

/** Control de una carga en curso. */
export interface CargaModelos {
  /** Descarta la carga y libera lo cargado, incluidas las respuestas tardías. */
  cancelar: () => void
}

type ResultadoPieza =
  | { estado: 'cargada'; cargado: ModeloCargado }
  | { estado: 'fallida' }
  | { estado: 'descartada' }

/**
 * Carga todas las piezas y entrega los modelos, o falla avisando y sin dejar
 * recursos retenidos. Nunca lanza: los errores se informan por `alFallar` o se
 * descartan si la carga ya estaba cancelada.
 */
export function cargarModelos({
  piezas,
  cargar,
  liberar,
  montar,
  alFallar,
  alTerminar,
}: CargaModelosEntrada): CargaModelos {
  let cancelada = false
  let fallo = false
  let entregada = false
  const liberados = new Set<Object3D>()
  // Modelos ya cargados que todavía no son de la escena; se liberan si la
  // carga falla o se cancela, y pasan a la escena solo al entregarlos.
  let retenidos: Object3D[] = []

  const soltar = (modelo: Object3D) => {
    if (liberados.has(modelo)) {
      return
    }
    liberados.add(modelo)
    liberar(modelo)
  }

  const soltarRetenidos = () => {
    const modelos = retenidos
    retenidos = []
    for (const modelo of modelos) {
      soltar(modelo)
    }
  }

  const tareas = piezas.map(async (pieza): Promise<ResultadoPieza> => {
    try {
      const modelo = await cargar(pieza.clave)
      // Cancelada o fallida: la carga que llega tarde se libera en el acto.
      if (cancelada || fallo) {
        soltar(modelo)
        return { estado: 'descartada' }
      }
      retenidos.push(modelo)
      return { estado: 'cargada', cargado: { pieza, modelo } }
    } catch {
      // Un fallo no deja a las demás cargas retenidas: se liberan enseguida y
      // las que lleguen después se liberan al resolverse.
      if (!fallo && !cancelada) {
        fallo = true
        soltarRetenidos()
        alFallar([pieza])
      }
      return { estado: 'fallida' }
    } finally {
      // Tras `alFallar`: el lote puede marcar el fallo antes de soltar la
      // identidad de esta petición.
      alTerminar?.(pieza)
    }
  })

  void Promise.all(tareas).then((resultados) => {
    if (cancelada || fallo) {
      soltarRetenidos()
      return
    }

    const cargados: ModeloCargado[] = []
    for (const resultado of resultados) {
      if (resultado.estado === 'cargada') {
        cargados.push(resultado.cargado)
      }
    }

    entregada = true
    retenidos = []
    try {
      montar(cargados)
    } catch {
      for (const cargado of cargados) {
        soltar(cargado.modelo)
      }
      alFallar(cargados.map((cargado) => cargado.pieza))
    }
  })

  return {
    cancelar: () => {
      // Ya montado: la escena libera sus modelos al desmontarse.
      if (entregada) {
        return
      }
      cancelada = true
      soltarRetenidos()
    },
  }
}
