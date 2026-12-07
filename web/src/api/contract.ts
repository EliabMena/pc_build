/**
 * Utilidades sobre el contrato OpenAPI que publica la API (spec 2.1).
 *
 * El contrato versionado está en `web/openapi.json` y los tipos generados en
 * `web/src/api/schema.d.ts`. Solo las usan el generador del cliente y las
 * pruebas: la aplicación consume la API con `src/api/client.ts`.
 */
import { resolve } from 'node:path'

/** Ruta del contrato publicado por la API, versionado en el repositorio. */
export const contractPath = resolve(import.meta.dir, '..', '..', 'openapi.json')

/** Ruta de los tipos generados a partir del contrato. */
export const typesPath = resolve(import.meta.dir, 'schema.d.ts')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Ordena las claves de forma recursiva para comparar documentos JSON. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`
  }
  if (isRecord(value)) {
    const claves = Object.keys(value).sort()
    return `{${claves.map((clave) => `${JSON.stringify(clave)}:${canonicalJson(value[clave])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/** Huella SHA-256 del contrato en forma canónica. */
export async function contractDigest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Comprueba que el documento es un contrato OpenAPI 3 utilizable. */
export function assertContract(value: unknown): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error('el contrato no es un objeto JSON')
  }
  const version = value['openapi']
  if (typeof version !== 'string' || !version.startsWith('3.')) {
    throw new Error(`el contrato debe declarar OpenAPI 3, se recibió ${String(version)}`)
  }
  if (!isRecord(value['paths'])) {
    throw new Error('el contrato no declara rutas')
  }
}
