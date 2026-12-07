/**
 * Utilidades del contrato OpenAPI que publica la API (spec 2.1).
 *
 * El contrato versionado vive en `web/openapi.json`, su huella en
 * `web/openapi.lock.json` y los tipos generados en `web/src/api/schema.d.ts`.
 * Solo lo usan el generador del cliente y sus pruebas.
 */
import { resolve } from 'node:path'

/** Ruta del contrato publicado por la API, versionado en el repositorio. */
export const contractPath = resolve(import.meta.dir, '..', '..', 'openapi.json')

/** Ruta de los tipos generados a partir del contrato. */
export const typesPath = resolve(import.meta.dir, 'schema.d.ts')

/** Ruta de la huella del contrato versionado. */
export const lockPath = resolve(import.meta.dir, '..', '..', 'openapi.lock.json')

/** `true` si el valor es un objeto JSON (sin arrays ni `null`). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Ordena las claves de forma recursiva para comparar documentos JSON. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((elemento) => canonicalJson(elemento)).join(',')}]`
  }
  if (isRecord(value)) {
    const claves = Object.keys(value).sort()
    return `{${claves
      .map((clave) => `${JSON.stringify(clave)}:${canonicalJson(value[clave])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/** Huella SHA-256 del contrato en forma canónica. */
export async function contractDigest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Huella del contrato versionado, escrita por `bun run gen:api`. */
export interface ContractLock {
  /** Nombre del archivo versionado al que pertenece la huella. */
  contract: string
  /** Huella SHA-256 del contrato en forma canónica. */
  digest: string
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

/** Contenido del archivo de huella para un digest dado. */
export function serializeContractLock(digest: string): string {
  const huella: ContractLock = { contract: 'openapi.json', digest }
  return `${JSON.stringify(huella, null, 2)}\n`
}

/** Lee la huella desde su texto JSON. `null` si falta o está dañada. */
export function parseContractLock(texto: string): ContractLock | null {
  let dato: unknown
  try {
    dato = JSON.parse(texto)
  } catch {
    return null
  }
  if (!isRecord(dato) || typeof dato['digest'] !== 'string' || dato['digest'] === '') {
    return null
  }
  return {
    contract: typeof dato['contract'] === 'string' ? dato['contract'] : 'openapi.json',
    digest: dato['digest'],
  }
}

/**
 * Unifica los saltos de línea a `\n`.
 *
 * Git puede dejar el árbol de trabajo en Windows con CRLF (`core.autocrlf`),
 * aunque el repositorio guarde LF. Comparar el texto normalizado evita que la
 * comprobación de tipos falle solo por el sistema operativo.
 */
export function normalizeNewlines(texto: string): string {
  return texto.replace(/\r\n?/g, '\n')
}

/** Escribe un archivo solo si cambia el contenido. Devuelve si cambió. */
export async function writeIfChanged(ruta: string, contenido: string): Promise<boolean> {
  const archivo = Bun.file(ruta)
  if (await archivo.exists()) {
    // El contenido generado siempre usa LF; un archivo con CRLF equivale a él.
    if (normalizeNewlines(await archivo.text()) === normalizeNewlines(contenido)) {
      return false
    }
  }
  await Bun.write(ruta, contenido)
  return true
}
