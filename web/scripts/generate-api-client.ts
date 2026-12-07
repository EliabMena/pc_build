#!/usr/bin/env bun
/**
 * Genera el cliente tipado del frontend desde el contrato OpenAPI que publica
 * la API (spec 2.1).
 *
 * El contrato se lee de `<API_URL>/openapi.json` (`API_URL` por defecto
 * `http://127.0.0.1:8080`) y se versiona en `web/openapi.json`. Los tipos se
 * generan con `openapi-typescript` en `web/src/api/schema.d.ts`; el cliente
 * HTTP se apoya en ellos con `openapi-fetch` (`web/src/api/client.ts`).
 *
 * La huella del contrato versionado vive en `web/openapi.lock.json` y la
 * actualiza `gen:api` en la misma pasada: no hay huella fija en el código.
 *
 * Modos:
 *   (por defecto)     toma el contrato de la API en vivo y regenera
 *                     `openapi.json`, `src/api/schema.d.ts` y
 *                     `openapi.lock.json`.
 *   --from-contract   regenera `src/api/schema.d.ts` desde el contrato
 *                     versionado, sin red.
 *   --check           comprueba que el contrato versionado, su huella y los
 *                     tipos generados están al día, y que el contrato publicado
 *                     por la API coincide con el versionado. Si la API no
 *                     responde o devuelve error, la comprobación falla: una
 *                     comprobación explícita no pasa sin comparar.
 *   --check --offline comprueba solo el contrato versionado, su huella y los
 *                     tipos, sin preguntar a ninguna API (offline explícito).
 */
import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript'
import {
  assertContract,
  canonicalJson,
  contractDigest,
  contractPath,
  lockPath,
  readContractLock,
  serializarContractLock,
  typesPath,
  writeIfChanged,
} from '../src/api/contract'

const defaultApiUrl = 'http://127.0.0.1:8080'

type Contract = Parameters<typeof openapiTS>[0]

/** Petición HTTP usada para hablar con la API. */
export type Peticion = (url: string, init?: RequestInit) => Promise<Response>

/** Base de la API: variable de entorno `API_URL` o el valor local por defecto. */
export function apiUrl(): string {
  return (process.env.API_URL ?? defaultApiUrl).replace(/\/+$/, '')
}

/** `true` si el entorno configura `API_URL` de forma explícita. */
export function apiUrlConfigured(): boolean {
  const valor = process.env.API_URL?.trim()
  return valor !== undefined && valor !== ''
}

/** Lee el contrato versionado en el repositorio. */
export async function readContractFile(): Promise<Record<string, unknown>> {
  const archivo = Bun.file(contractPath)
  if (!(await archivo.exists())) {
    throw new Error(`falta el contrato versionado en ${contractPath}`)
  }
  const contrato: unknown = JSON.parse(await archivo.text())
  assertContract(contrato)
  return contrato
}

/** Descarga el contrato que publica la API en vivo. */
export async function fetchLiveContract(
  timeoutMs = 3000,
  pedir: Peticion = fetch,
): Promise<Record<string, unknown>> {
  const destino = `${apiUrl()}/openapi.json`
  const respuesta = await pedir(destino, { signal: AbortSignal.timeout(timeoutMs) })
  if (!respuesta.ok) {
    throw new Error(`la API respondió ${respuesta.status} en ${destino}`)
  }
  const contrato: unknown = await respuesta.json()
  assertContract(contrato)
  return contrato
}

/**
 * Genera los tipos con el mismo resultado que la CLI de `openapi-typescript`
 * (misma cabecera y mismo imprime de tipos).
 */
export async function generateTypes(contrato: unknown): Promise<string> {
  return `${COMMENT_HEADER}${astToString(await openapiTS(contrato as Contract))}`
}

function serializarContrato(contrato: Record<string, unknown>): string {
  return `${JSON.stringify(contrato, null, 2)}\n`
}

/** Rutas que escribe la regeneración del cliente tipado. */
export interface RutasGeneracion {
  /** Contrato versionado. */
  contrato: string
  /** Tipos generados. */
  tipos: string
  /** Huella del contrato versionado. */
  huella: string
}

/** Resultado de una regeneración: qué archivos cambiaron. */
export interface ResultadoRegeneracion {
  contratoCambiado: boolean
  tiposCambiados: boolean
  huellaCambiada: boolean
  /** Huella del contrato regenerado. */
  huella: string
}

/**
 * Regenera el contrato versionado, los tipos y la huella desde el contrato
 * publicado por la API. La huella se actualiza siempre junto al contrato:
 * `gen:api` no deja huellas fijas que haya que tocar a mano.
 */
export async function regenerar(
  rutas: RutasGeneracion,
  contrato: Record<string, unknown>,
): Promise<ResultadoRegeneracion> {
  const huella = await contractDigest(contrato)
  const contratoCambiado = await writeIfChanged(rutas.contrato, serializarContrato(contrato))
  const tiposCambiados = await writeIfChanged(rutas.tipos, await generateTypes(contrato))
  const huellaCambiada = await writeIfChanged(rutas.huella, serializarContractLock(huella))
  return { contratoCambiado, tiposCambiados, huellaCambiada, huella }
}

/** Entradas de la comprobación del contrato. */
export interface OpcionesComprobacion {
  /** Contrato versionado en el repositorio. */
  versionado: Record<string, unknown>
  /** Trae el contrato publicado por la API; lanza si no responde o devuelve error. */
  fetchEnVivo: () => Promise<Record<string, unknown>>
  /** `true` si `API_URL` está configurada en el entorno. */
  apiConfigurada: boolean
  /** Modo offline explícito: no se pregunta a ninguna API. */
  offline: boolean
  /** Contenido actual de `src/api/schema.d.ts`. */
  tiposActuales: string
  /** Huella registrada por `gen:api`; `null` si no hay archivo de huella. */
  digestRegistrado: string | null
}

/** Resultado de la comprobación: código de salida, mensajes y errores. */
export interface ResultadoComprobacion {
  codigo: number
  lineas: string[]
  errores: string[]
}

/**
 * Comprueba que el cliente tipado está al día con el contrato publicado.
 *
 * Nunca pasa sin comparar: si la API no responde o devuelve error, falla y
 * dice por qué. Solo el modo offline explícito (`--check --offline`) acepta
 * no comparar con ninguna API, y lo dice en la salida.
 */
export async function comprobarContrato(
  opciones: OpcionesComprobacion,
): Promise<ResultadoComprobacion> {
  const lineas: string[] = []
  const errores: string[] = []

  const tipos = await generateTypes(opciones.versionado)
  if (opciones.tiposActuales !== tipos) {
    errores.push('src/api/schema.d.ts no coincide con el contrato versionado: ejecuta bun run gen:api')
  }

  if (opciones.digestRegistrado === null) {
    errores.push('falta la huella del contrato (openapi.lock.json): ejecuta bun run gen:api')
  } else if ((await contractDigest(opciones.versionado)) !== opciones.digestRegistrado) {
    errores.push(
      'el contrato versionado no coincide con la huella registrada: se editó a mano; ejecuta bun run gen:api',
    )
  }

  if (opciones.offline) {
    lineas.push('modo offline explícito: no se comparó el contrato con ninguna API en vivo')
  } else {
    let enVivo: Record<string, unknown> | null = null
    try {
      enVivo = await opciones.fetchEnVivo()
    } catch (fallo) {
      const detalle = (fallo as Error).message
      if (opciones.apiConfigurada) {
        errores.push(
          `API_URL está configurada (${apiUrl()}) pero la API no respondió correctamente: ${detalle}`,
        )
      } else {
        errores.push(
          `no hay API configurada (API_URL) y la API por defecto no respondió correctamente: ${detalle}. ` +
            'Usa bun run check:api:offline para comprobar solo el contrato versionado',
        )
      }
    }
    if (enVivo && canonicalJson(enVivo) !== canonicalJson(opciones.versionado)) {
      errores.push('el contrato publicado por la API difiere del versionado: ejecuta bun run gen:api')
    }
  }

  if (errores.length === 0) {
    lineas.push('el contrato versionado, su huella y los tipos generados están al día')
    if (!opciones.offline) {
      lineas.push('el contrato publicado por la API coincide con el versionado')
    }
  }

  return { codigo: errores.length === 0 ? 0 : 1, lineas, errores }
}

function parseMode(args: string[]): 'live' | 'contract' | 'check' {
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
  const offline = args.includes('--offline')

  if (offline && modo !== 'check') {
    throw new Error('--offline solo es válido junto a --check')
  }

  if (modo === 'live') {
    const contrato = await fetchLiveContract()
    const resultado = await regenerar(
      { contrato: contractPath, tipos: typesPath, huella: lockPath },
      contrato,
    )
    console.log(
      `contrato de ${apiUrl()} en openapi.json ${resultado.contratoCambiado ? 'actualizado' : 'sin cambios'}; ` +
        `tipos en src/api/schema.d.ts ${resultado.tiposCambiados ? 'actualizados' : 'sin cambios'}; ` +
        `huella en openapi.lock.json ${resultado.huellaCambiada ? 'actualizada' : 'sin cambios'}`,
    )
    return 0
  }

  if (modo === 'contract') {
    const contrato = await readContractFile()
    const tipos = await generateTypes(contrato)
    const cambiado = await writeIfChanged(typesPath, tipos)
    console.log(`tipos ${cambiado ? 'actualizados' : 'sin cambios'} en src/api/schema.d.ts`)
    return 0
  }

  const versionado = await readContractFile()
  const bloqueo = await readContractLock()
  const resultado = await comprobarContrato({
    versionado,
    fetchEnVivo: () => fetchLiveContract(),
    apiConfigurada: apiUrlConfigured(),
    offline,
    tiposActuales: await Bun.file(typesPath).text(),
    digestRegistrado: bloqueo?.digest ?? null,
  })
  for (const linea of resultado.lineas) {
    console.log(linea)
  }
  for (const error of resultado.errores) {
    console.error(error)
  }
  return resultado.codigo
}

if (import.meta.main) {
  try {
    process.exit(await main())
  } catch (fallo) {
    console.error(`fallo: ${(fallo as Error).message}`)
    process.exit(1)
  }
}
