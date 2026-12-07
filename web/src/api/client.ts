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

/** Espera máxima por defecto de una petición a la API. */
export const DEFAULT_API_TIMEOUT_MS = 3000

export interface ApiClientOptions {
  /** Cliente HTTP alternativo. En pruebas evita depender de la red. */
  fetch?: (request: Request) => Promise<Response>
  /**
   * Espera máxima en milisegundos antes de abortar la petición.
   *
   * Evita que el loader del SSR quede colgado si la API no responde. Un valor
   * menor o igual a cero desactiva el límite.
   */
  timeoutMs?: number
}

/**
 * Crea el cliente de la API a partir del contrato generado.
 *
 * La URL base es obligatoria: la web no supone dónde vive el backend (ver
 * `resolveApiBaseUrl` en `src/api/config.ts`). Toda petición se aborta pasado
 * `timeoutMs` para que una API que no responde no bloquee el servidor.
 */
export function createApiClient(baseUrl: string, options: ApiClientOptions = {}) {
  const pedir = options.fetch ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS

  const withTimeout = (request: Request): Promise<Response> => {
    if (timeoutMs <= 0) {
      return pedir(request)
    }
    const limite = AbortSignal.timeout(timeoutMs)
    const signal = request.signal ? AbortSignal.any([request.signal, limite]) : limite
    return pedir(new Request(request, { signal }))
  }

  return createClient<ApiPaths>({ baseUrl, fetch: withTimeout })
}
