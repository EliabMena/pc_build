/**
 * Mensajes de error entendibles en español (spec 3.1).
 *
 * El detalle técnico se queda en los registros del servidor: aquí solo se
 * muestra qué pasó y qué puede hacer la persona.
 */

/** Resultado de una operación de la API que puede fallar sin lanzar. */
export type ResultadoApi<T> = { ok: true; data: T } | { ok: false; message: string }

/** Devuelve los datos o lanza el mensaje ya traducido por la capa de API. */
export function desenvolver<T>(resultado: ResultadoApi<T>): T {
  if (!resultado.ok) {
    throw new Error(resultado.message)
  }
  return resultado.data
}

/** `true` si el texto parece un fallo de red, no una respuesta de la API. */
function esFalloDeRed(texto: string): boolean {
  const minusculas = texto.toLowerCase()
  return (
    minusculas.includes('fetch failed') ||
    minusculas.includes('failed to fetch') ||
    minusculas.includes('networkerror') ||
    minusculas.includes('network error') ||
    minusculas.includes('load failed') ||
    minusculas.includes('timed out') ||
    minusculas.includes('timeout') ||
    minusculas.includes('aborted') ||
    minusculas.includes('econnrefused')
  )
}

/** Mensaje de conexión para fallos de red o de configuración. */
export function mensajeDeConexion(fallo: unknown): string {
  const texto = fallo instanceof Error ? fallo.message : ''
  if (texto.includes('API_URL')) {
    return 'La aplicación no tiene configurada la dirección de la API. Avisa a quien administra el servicio.'
  }
  return 'No se pudo conectar con la API. Comprueba que el servicio esté disponible e inténtalo de nuevo.'
}

/** Mensaje en español para cualquier fallo mostrado en pantalla. */
export function mensajeDeError(fallo: unknown): string {
  if (fallo instanceof Error) {
    if (esFalloDeRed(fallo.message)) {
      return mensajeDeConexion(fallo)
    }
    const texto = fallo.message.trim()
    if (texto !== '') {
      return texto
    }
  }
  return 'No se pudo completar la solicitud. Inténtalo de nuevo.'
}
