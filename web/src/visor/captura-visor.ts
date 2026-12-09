/**
 * Captura del visor (spec 4.7).
 *
 * Decide antes de dibujar: con el visor pausado (pestaña oculta o contenedor
 * fuera de pantalla) no se renderiza para capturar. La UI recibe un motivo y
 * muestra un mensaje coherente, en vez de un fallo genérico. Sin DOM ni
 * `three`: se prueba solo.
 */

/** Motivo por el que una captura no se puede completar. */
export type MotivoCaptura = 'visor-oculto' | 'lienzo-vacio' | 'navegador'

/** Resultado de una captura: PNG listo o el motivo del fallo. */
export type ResultadoCaptura =
  | { estado: 'lista'; dataUrl: string }
  | { estado: 'fallo'; motivo: MotivoCaptura }

/**
 * Motivo anterior a renderizar, o `null` si se puede capturar.
 *
 * Pausado manda sobre el tamaño: aunque el lienzo conserve sus píxeles del
 * último cuadro, no se vuelve a dibujar fuera de pantalla.
 */
export function motivoCaptura(
  pausado: boolean,
  ancho: number,
  alto: number,
): MotivoCaptura | null {
  if (pausado) return 'visor-oculto'
  if (ancho <= 0 || alto <= 0) return 'lienzo-vacio'
  return null
}

/** Mensaje de UI para cada motivo; en español y sin detalle técnico. */
export function mensajeCapturaFallida(motivo: MotivoCaptura): string {
  if (motivo === 'visor-oculto') {
    return 'El visor no está visible; vuelve a la escena para descargar la captura.'
  }
  if (motivo === 'lienzo-vacio') {
    return 'El visor todavía no tiene tamaño en pantalla; intenta de nuevo.'
  }
  return 'No se pudo capturar la vista en este navegador.'
}
