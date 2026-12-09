/**
 * Contador de cuadros para medir el visor (spec 4.7).
 *
 * Solo se activa con `?fps=1` en la URL. No envía nada ni guarda datos: cuenta
 * los cuadros que el visor dibuja de verdad y los muestra en pantalla para la
 * medición manual con las herramientas del navegador. Un visor en reposo no
 * dibuja, así que el contador baja a cero; eso es evidencia de la pausa, no un
 * fallo. Sin DOM ni `three`: se prueba solo.
 */

/** Parámetro de URL que enciende la medición. */
export const PARAMETRO_FPS = 'fps'

/** `true` solo con `?fps=1`; cualquier otro valor deja la medición apagada. */
export function fpsActivo(busqueda: string): boolean {
  const parametros = new URLSearchParams(busqueda)
  return parametros.get(PARAMETRO_FPS) === '1'
}

/** Medidor local: recibe el instante de cada dibujo y calcula la tasa. */
export interface MedidorFps {
  /** Anota un cuadro dibujado en el instante dado (ms). */
  registrar: (ahoraMs: number) => void
  /**
   * Cuadros por segundo en la última ventana. `null` mientras no haya dos
   * muestras; `0` si la ventana quedó vacía (visor pausado o en reposo).
   */
  valor: (ahoraMs: number) => number | null
}

/**
 * Crea un medidor de ventana deslizante.
 *
 * La tasa se calcula entre la primera y la última marca de la ventana, no
 * contando marcas contra el reloj: así una pausa real se ve como `0` y un
 * cuadro aislado no inventa una cifra.
 */
export function crearMedidorFps(ventanaMs = 1000): MedidorFps {
  const marcas: number[] = []
  return {
    registrar: (ahoraMs) => {
      marcas.push(ahoraMs)
    },
    valor: (ahoraMs) => {
      while (marcas.length > 0 && ahoraMs - marcas[0]! > ventanaMs) {
        marcas.shift()
      }
      if (marcas.length === 0) return 0
      if (marcas.length === 1) return null
      const primera = marcas[0]!
      const ultima = marcas[marcas.length - 1]!
      const segundos = (ultima - primera) / 1000
      return segundos > 0 ? (marcas.length - 1) / segundos : null
    },
  }
}
