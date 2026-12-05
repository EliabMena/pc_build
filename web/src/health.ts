/** Forma mínima de `GET /health` (el contrato real llega en el spec 2.1). */
export interface HealthResponse {
  status: string
  database: string
}

/** Indica si la API respondió y su base de datos está disponible. */
export function isApiConnected(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const { status, database } = body as Partial<HealthResponse>
  return status === 'ok' && database === 'ok'
}
