/**
 * Configuración de la URL de la API (spec 2.1).
 *
 * La web nunca asume dónde vive el backend: la URL base llega por la variable
 * de entorno `API_URL` (ver `.env.example`).
 */

/** Variables de entorno disponibles (proceso o inyección en pruebas). */
export type Environment = Record<string, string | undefined>

/**
 * URL base de la API desde `API_URL`, sin barras finales.
 *
 * Falla con un mensaje en español si falta la variable o no es una URL
 * `http`/`https`: la web no inventa una ruta por defecto.
 */
export function resolveApiBaseUrl(env: Environment = process.env): string {
  const valor = env['API_URL']?.trim()
  if (valor === undefined || valor === '') {
    throw new Error('falta API_URL: configura la URL base de la API')
  }

  const sinBarras = valor.replace(/\/+$/, '')
  let url: URL
  try {
    url = new URL(sinBarras)
  } catch {
    throw new Error('API_URL debe ser una URL http o https')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('API_URL debe ser una URL http o https')
  }
  return sinBarras
}
