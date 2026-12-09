/**
 * Pausa del visor fuera de pantalla (spec 4.7).
 *
 * El visor 3D no debe gastar cuadros cuando la pestaña está oculta o cuando su
 * contenedor quedó fuera de la ventana (por ejemplo, al seguir bajando en el
 * armador). Este módulo combina ambas señales y avisa solo cuando el estado
 * cambia; no conoce el DOM ni `three`, así se prueba con observadores falsos.
 */

/** Indica si el visor debe dejar de dibujar. */
export function debePausarVisor(oculto: boolean, enPantalla: boolean): boolean {
  return oculto || !enPantalla
}

/** Fuentes reales (o simuladas) de visibilidad. */
export interface ObservadorVisibilidad {
  /** La pestaña está oculta. */
  oculto: () => boolean
  /**
   * Observa si el elemento sigue en pantalla y avisa en cada cambio.
   * Devuelve la baja del observador.
   */
  observarPantalla: (
    elemento: Element,
    aviso: (enPantalla: boolean) => void,
  ) => () => void
  /** Avisa de cada cambio de visibilidad del documento. Devuelve la baja. */
  alCambiarDocumento: (aviso: () => void) => () => void
}

/**
 * Conecta las dos señales y entrega el estado de pausa al visor.
 *
 * Emite una vez al conectar y después solo en los cambios reales. La baja
 * desconecta el observador de intersección y retira el oyente del documento.
 */
export function controlarVisibilidad(
  observador: ObservadorVisibilidad,
  elemento: Element,
  alCambiar: (pausado: boolean) => void,
): () => void {
  let oculto = observador.oculto()
  let enPantalla = true
  let pausado = debePausarVisor(oculto, enPantalla)

  const avisar = () => {
    const siguiente = debePausarVisor(oculto, enPantalla)
    if (siguiente === pausado) {
      return
    }
    pausado = siguiente
    alCambiar(pausado)
  }

  alCambiar(pausado)
  const bajaDocumento = observador.alCambiarDocumento(() => {
    oculto = observador.oculto()
    avisar()
  })
  const bajaPantalla = observador.observarPantalla(elemento, (visible) => {
    enPantalla = visible
    avisar()
  })

  return () => {
    bajaDocumento()
    bajaPantalla()
  }
}
