/**
 * Decisión de redibujo y ciclo del visor (spec 4.6).
 *
 * Tres fuentes mueven la escena: el montaje animado, la órbita y el límite de
 * cámara. El giro automático y su amortiguación los resuelve
 * `OrbitControls.update()`, que además avisa por `change`; el visor ya escucha
 * ese aviso. La comprobación de la caja solo se consulta si las otras dos están
 * quietas, igual que en el ciclo, por eso llega como función. Sin ninguna de
 * las tres no hay nada nuevo que mostrar y el visor puede quedarse sin dibujar.
 *
 * Sin dependencias de `three` ni del DOM: se prueba sola.
 */

/** Indica si el cuadro actual necesita un dibujo nuevo. */
export function cuadroNecesitaDibujo(
  animando: boolean,
  movido: boolean,
  fuera: () => boolean,
): boolean {
  return animando || movido || fuera()
}

/** Fuentes del ciclo real del visor; el navegador y la escena las aportan. */
export interface FuentesCicloVisor {
  /** Programa el próximo cuadro y devuelve su identificador. */
  pedirCuadro: (siguiente: (ahora: number) => void) => number
  /** Cancela un cuadro pendiente. */
  cancelarCuadro: (identificador: number) => void
  /** Reloj de alta resolución del navegador. */
  ahora: () => number
  /** Avanza el montaje animado y dice si sigue en movimiento. */
  animarMontaje: (dt: number) => boolean
  /** Actualiza la órbita; `true` si movió la cámara. */
  actualizarControles: () => boolean
  /** Corrige la cámara si quedó dentro de la caja de la escena. */
  mantenerFuera: () => boolean
  /** Dibuja la escena. */
  dibujar: () => void
}

/** Ciclo vivo: `cancelar` detiene el próximo cuadro y no agenda otro. */
export interface CicloVisor {
  cancelar: () => void
}

/**
 * Arranca el ciclo de cuadros del visor.
 *
 * Es el mismo bucle que corría dentro de `montarEscena`: agenda el siguiente
 * cuadro antes de actualizar, acota el delta a 0.1 s y solo dibuja cuando el
 * montaje, la órbita o el límite de cámara tienen algo nuevo que mostrar. Las
 * fuentes entran por parámetro para poder probarlo con un RAF y un reloj
 * controlados, sin cambiar lo que hace en el navegador.
 */
export function iniciarCicloVisor(fuentes: FuentesCicloVisor): CicloVisor {
  let animacion = 0
  let ultimo = fuentes.ahora()
  let cancelado = false
  const ciclo = (ahora: number) => {
    if (cancelado) return
    animacion = fuentes.pedirCuadro(ciclo)
    const dt = Math.min(Math.max((ahora - ultimo) / 1000, 0), 0.1)
    ultimo = ahora
    const animando = fuentes.animarMontaje(dt)
    const movido = fuentes.actualizarControles()
    if (cuadroNecesitaDibujo(animando, movido, fuentes.mantenerFuera)) {
      fuentes.dibujar()
    }
  }
  animacion = fuentes.pedirCuadro(ciclo)
  return {
    cancelar: () => {
      cancelado = true
      fuentes.cancelarCuadro(animacion)
    },
  }
}
