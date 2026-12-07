/**
 * Cliente HTTP tipado de la API (spec 2.1).
 *
 * Los tipos vienen del contrato OpenAPI que publica el servicio
 * (`src/api/schema.d.ts`, generado con `bun run gen:api`). La web no calcula
 * nada: solo consume lo que responde la API.
 */
import createClient from 'openapi-fetch'
import type { paths } from './schema'

/** Rutas y respuestas declaradas en el contrato publicado por la API. */
export type ApiPaths = paths

/** Cliente de la API con los tipos del contrato. */
export type ApiClient = ReturnType<typeof createApiClient>

export interface ApiClientOptions {
  /** Cliente HTTP alternativo. En pruebas evita depender de la red. */
  fetch?: (request: Request) => Promise<Response>
}

/**
 * Crea el cliente de la API a partir del contrato generado.
 *
 * La URL base es obligatoria: la web no supone dónde vive el backend (ver
 * `resolveApiBaseUrl` en `src/api/config.ts`).
 */
export function createApiClient(baseUrl: string, options: ApiClientOptions = {}) {
  return createClient<ApiPaths>({ baseUrl, fetch: options.fetch })
}
