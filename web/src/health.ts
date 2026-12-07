import type { components } from './api/schema'

/** Respuesta de `GET /health` según el contrato publicado por la API. */
export type HealthResponse = components['schemas']['Health']

/** Indica si la API respondió y su base de datos está disponible. */
export function isApiConnected(body: unknown): body is HealthResponse {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const { status, database } = body as Partial<HealthResponse>
  return status === 'ok' && database === 'ok'
}
