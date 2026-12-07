#!/usr/bin/env bun
/**
 * Genera el cliente tipado del frontend desde el contrato OpenAPI que publica
 * la API (spec 2.1).
 *
 * No asume dónde vive el backend: la URL completa del contrato llega por
 * `OPENAPI_URL` (por ejemplo `https://host/openapi.json`). El contrato
 * descargado se versiona en `web/openapi.json` para poder regenerar los tipos
 * sin red; los tipos salen de `openapi-typescript` en `web/src/api/schema.d.ts`
 * y el cliente HTTP se apoya en ellos con `openapi-fetch`
 * (`web/src/api/client.ts`). La huella del contrato versionado queda en
 * `web/openapi.lock.json`.
 *
 * Modos:
 *   (por defecto)     descarga el contrato de `OPENAPI_URL` y regenera
 *                     `openapi.json`, `src/api/schema.d.ts` y
 *                     `openapi.lock.json`.
 *   --from-contract   regenera `src/api/schema.d.ts` desde el contrato
 *                     versionado, sin red.
 *   --check           comprueba que los tipos y la huella corresponden al
 *                     contrato versionado, sin red.
 *   --check --live    además compara el contrato versionado con el publicado
 *                     por `OPENAPI_URL`.
 */
import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript'
import {
  assertContract,
  canonicalJson,
  contractDigest,
  contractPath,
  lockPath,
  normalizeNewlines,
  parseContractLock,
  serializeContractLock,
  typesPath,
  writeIfChanged,
  type ContractLock,
} from '../src/api/contract'

/** Petición HTTP usada para descargar el contrato. */
export type Peticion = (url: string, init?: RequestInit) => Promise<Response>

/** Tipo de documento que acepta `openapi-typescript`. */
type Contract = Parameters<typeof openapiTS>[0]

/**
 * URL completa del contrato desde `OPENAPI_URL`.
 *
 * Falla con un mensaje en español si falta la variable o no es una URL
 * `http`/`https`: no se supone la ruta del backend.
 */
export function openapiUrlFromEnv(env: Record<string, string | undefined> = process.env): string {
  const valor = env['OPENAPI_URL']?.trim()
  if (valor === undefined || valor === '') {
    throw new Error(
      'falta OPENAPI_URL: configura la URL completa del contrato OpenAPI que publica la API',
    )
  }
  let url: URL
  try {
    url = new URL(valor)
  } catch {
    throw new Error('OPENAPI_URL debe ser una URL http o https')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('OPENAPI_URL debe ser una URL http o https')
  }
  return valor
}

/** Descarga el contrato publicado en `url` y valida que sea OpenAPI 3. */
export async function fetchContract(
  url: string,
  opciones: { timeoutMs?: number; request?: Peticion } = {},
): Promise<Record<string, unknown>> {
  const pedir = opciones.request ?? fetch
  const respuesta = await pedir(url, {
    signal: AbortSignal.timeout(opciones.timeoutMs ?? 3000),
  })
  if (!respuesta.ok) {
    throw new Error(`la API respondió ${respuesta.status} en ${url}`)
  }
  const contrato: unknown = await respuesta.json()
  assertContract(contrato)
  return contrato
}

/** Lee el contrato versionado en el repositorio. */
export async function readContractFile(ruta = contractPath): Promise<Record<string, unknown>> {
  const archivo = Bun.file(ruta)
  if (!(await archivo.exists())) {
    throw new Error(`falta el contrato versionado en ${ruta}`)
  }
  const contrato: unknown = JSON.parse(await archivo.text())
  assertContract(contrato)
  return contrato
}

/** Genera los tipos con el mismo resultado que la CLI de `openapi-typescript`. */
export async function generateTypes(contrato: unknown): Promise<string> {
  // `openapi-typescript` normaliza el documento recibido; generamos sobre una
  // copia para no alterar el contrato versionado ni su huella.
  const copia = structuredClone(contrato)
  return `${COMMENT_HEADER}${astToString(await openapiTS(copia as Contract))}`
}

/** Rutas que escribe la regeneración del cliente tipado. */
export interface RutasGeneracion {
  /** Contrato versionado. */
  contract: string
  /** Tipos generados. */
  types: string
  /** Huella del contrato versionado. */
  lock: string
}

/** Resultado de una regeneración: qué archivos cambiaron. */
export interface ResultadoRegeneracion {
  contractChanged: boolean
  typesChanged: boolean
  lockChanged: boolean
  /** Huella del contrato regenerado. */
  digest: string
}

function serializarContrato(contrato: Record<string, unknown>): string {
  return `${JSON.stringify(contrato, null, 2)}\n`
}

/**
 * Regenera el contrato versionado, los tipos y la huella desde el contrato
 * publicado por la API. Repetir con el mismo contrato no cambia nada.
 */
export async function regenerate(
  rutas: RutasGeneracion,
  contrato: Record<string, unknown>,
  escribir: (ruta: string, contenido: string) => Promise<boolean> = writeIfChanged,
): Promise<ResultadoRegeneracion> {
  const digest = await contractDigest(contrato)
  const contractChanged = await escribir(rutas.contract, serializarContrato(contrato))
  const typesChanged = await escribir(rutas.types, await generateTypes(contrato))
  const lockChanged = await escribir(rutas.lock, serializeContractLock(digest))
  return { contractChanged, typesChanged, lockChanged, digest }
}

/** Entradas de la comprobación local del cliente. */
export interface OpcionesComprobacionLocal {
  /** Contrato versionado en el repositorio. */
  versioned: Record<string, unknown>
  /** Contenido actual de `src/api/schema.d.ts`. */
  typesActuales: string
  /** Huella registrada; `null` si no existe. */
  lock: ContractLock | null
}

/**
 * Comprueba que los tipos generados y la huella corresponden al contrato
 * versionado. Devuelve los errores encontrados (vacío si todo está al día).
 *
 * Los tipos se comparan con los saltos de línea normalizados: en Windows el
 * árbol de trabajo puede tener CRLF sin que el contenido generado cambie.
 */
export async function checkLocal(opciones: OpcionesComprobacionLocal): Promise<string[]> {
  const errores: string[] = []

  if (
    normalizeNewlines(opciones.typesActuales) !==
    normalizeNewlines(await generateTypes(opciones.versioned))
  ) {
    errores.push(
      'src/api/schema.d.ts no coincide con el contrato versionado: ejecuta bun run gen:api',
    )
  }

  if (opciones.lock === null) {
    errores.push('falta la huella del contrato (openapi.lock.json): ejecuta bun run gen:api')
  } else if ((await contractDigest(opciones.versioned)) !== opciones.lock.digest) {
    errores.push(
      'el contrato versionado no coincide con la huella registrada: se editó a mano; ejecuta bun run gen:api',
    )
  }

  return errores
}

/** Lee la huella registrada; `null` si no existe o está dañada. */
export async function readLockFile(ruta = lockPath): Promise<ContractLock | null> {
  const archivo = Bun.file(ruta)
  if (!(await archivo.exists())) {
    return null
  }
  return parseContractLock(await archivo.text())
}

type Modo = 'live' | 'contract' | 'check'

function parseMode(args: string[]): Modo {
  if (args.includes('--from-contract')) {
    return 'contract'
  }
  if (args.includes('--check')) {
    return 'check'
  }
  return 'live'
}

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  const modo = parseMode(args)
  const conApi = args.includes('--live')

  if (conApi && modo !== 'check') {
    throw new Error('--live solo es válido junto a --check')
  }

  if (modo === 'live') {
    const url = openapiUrlFromEnv()
    const contrato = await fetchContract(url)
    const resultado = await regenerate(
      { contract: contractPath, types: typesPath, lock: lockPath },
      contrato,
    )
    console.log(
      `contrato de ${url} en openapi.json ${resultado.contractChanged ? 'actualizado' : 'sin cambios'}; ` +
        `tipos en src/api/schema.d.ts ${resultado.typesChanged ? 'actualizados' : 'sin cambios'}; ` +
        `huella en openapi.lock.json ${resultado.lockChanged ? 'actualizada' : 'sin cambios'}`,
    )
    return 0
  }

  if (modo === 'contract') {
    const contrato = await readContractFile()
    const cambiado = await writeIfChanged(typesPath, await generateTypes(contrato))
    console.log(`tipos ${cambiado ? 'actualizados' : 'sin cambios'} en src/api/schema.d.ts`)
    return 0
  }

  const versionado = await readContractFile()
  const errores = await checkLocal({
    versioned: versionado,
    typesActuales: await Bun.file(typesPath).text(),
    lock: await readLockFile(),
  })

  if (conApi) {
    try {
      const enVivo = await fetchContract(openapiUrlFromEnv())
      if (canonicalJson(enVivo) !== canonicalJson(versionado)) {
        errores.push('el contrato publicado por la API difiere del versionado: ejecuta bun run gen:api')
      }
    } catch (fallo) {
      errores.push(`no se pudo comparar con la API: ${(fallo as Error).message}`)
    }
  }

  if (errores.length === 0) {
    console.log(
      conApi
        ? 'el contrato versionado, su huella, los tipos y el contrato publicado por la API están al día'
        : 'el contrato versionado, su huella y los tipos generados están al día',
    )
    return 0
  }
  for (const error of errores) {
    console.error(error)
  }
  return 1
}

if (import.meta.main) {
  try {
    process.exit(await main())
  } catch (fallo) {
    console.error(`fallo: ${(fallo as Error).message}`)
    process.exit(1)
  }
}
