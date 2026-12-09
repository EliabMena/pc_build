/**
 * Decisión de redibujo y ciclo del visor (specs 4.6 y 4.7).
 *
 * Tres fuentes mueven la escena: el montaje animado, la órbita y el límite de
 * cámara. El giro automático y su amortiguación los resuelve
 * `OrbitControls.update()`, que además avisa por `change`; el visor ya escucha
 * ese aviso. La órbita recibe el mismo delta en segundos que el montaje: desde
 * three 0.187 `update(deltaTime)` calcula el giro por tiempo y no por cuadro,
 * así que el perfil bajo (30 FPS) gira a la misma velocidad angular que 60 FPS.
 * La comprobación de la caja solo se consulta si las otras dos están quietas,
 * igual que en el ciclo, por eso llega como función. Sin ninguna de las tres no
 * hay nada nuevo que mostrar y el visor puede quedarse sin dibujar.
 *
 * En 4.7 el ciclo se puede pausar cuando el visor no está visible y acepta un
 * tope de cuadros para los equipos débiles. `pausar` suelta el RAF pendiente;
 * `reanudar` vuelve a agendar y descarta el tiempo que estuvo detenido.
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
  /** Actualiza la órbita con el delta en segundos; `true` si movió la cámara. */
  actualizarControles: (dt: number) => boolean
  /** Corrige la cámara si quedó dentro de la caja de la escena. */
  mantenerFuera: () => boolean
  /** Dibuja la escena. */
  dibujar: () => void
  /**
   * Tope de cuadros por segundo; `0` o ausente no limita. En equipos débiles
   * se procesa un cuadro de cada dos a 60 Hz y el delta se acumula.
   */
  limiteFps?: number
}

/** Ciclo vivo: `cancelar` detiene el próximo cuadro y no agenda otro. */
export interface CicloVisor {
  cancelar: () => void
  /** Detiene el ciclo y suelta el cuadro agendado. */
  pausar: () => void
  /** Vuelve a agendar desde el instante actual. */
  reanudar: () => void
  /** `false` mientras está pausado o cancelado. */
  estaActivo: () => boolean
}

/**
 * Arranca el ciclo de cuadros del visor.
 *
 * Es el mismo bucle que corría dentro de `montarEscena`: agenda el siguiente
 * cuadro antes de actualizar, acota el delta a 0.1 s y solo dibuja cuando el
 * montaje, la órbita o el límite de cámara tienen algo nuevo que mostrar. El
 * delta acotado alimenta por igual al montaje y a `OrbitControls.update(dt)`:
 * con el tope de 30 FPS el giro conserva su velocidad angular, y por debajo de
 * 10 FPS se ralentiza en vez de dar un salto. Al reanudar, el tiempo oculto se
 * descarta (`ultimo` vuelve a `ahora`), así que no hay salto de giro ni de
 * animación. Las fuentes entran por parámetro para poder probarlo con un RAF y
 * un reloj controlados, sin cambiar lo que hace en el navegador.
 */
export function iniciarCicloVisor(fuentes: FuentesCicloVisor): CicloVisor {
  const limite = fuentes.limiteFps ?? 0
  const intervalo = limite > 0 ? 1000 / limite : 0
  let animacion: number | null = null
  let ultimo = fuentes.ahora()
  let cancelado = false
  let pausado = false

  function ciclo(ahora: number) {
    animacion = null
    if (cancelado || pausado) return
    agendar()
    // Con tope, el cuadro llega antes de tiempo: no se procesa ni se reinicia
    // el reloj, así el delta del próximo cuadro procesado acumula el intervalo.
    if (intervalo > 0 && ahora - ultimo < intervalo - 0.5) return
    const dt = Math.min(Math.max((ahora - ultimo) / 1000, 0), 0.1)
    ultimo = ahora
    const animando = fuentes.animarMontaje(dt)
    const movido = fuentes.actualizarControles(dt)
    if (cuadroNecesitaDibujo(animando, movido, fuentes.mantenerFuera)) {
      fuentes.dibujar()
    }
  }

  function agendar() {
    animacion = fuentes.pedirCuadro(ciclo)
  }

  agendar()

  return {
    cancelar: () => {
      cancelado = true
      pausado = false
      if (animacion !== null) {
        fuentes.cancelarCuadro(animacion)
        animacion = null
      }
    },
    pausar: () => {
      if (cancelado || pausado) return
      pausado = true
      if (animacion !== null) {
        fuentes.cancelarCuadro(animacion)
        animacion = null
      }
    },
    reanudar: () => {
      if (cancelado || !pausado) return
      pausado = false
      // El tiempo oculto no se convierte en salto de animación.
      ultimo = fuentes.ahora()
      agendar()
    },
    estaActivo: () => !cancelado && !pausado,
  }
}
