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
 * Modos:
 *   (por defecto)     toma el contrato de la API en vivo y regenera
 *                     `openapi.json` y `src/api/schema.d.ts`.
 *   --from-contract   regenera `src/api/schema.d.ts` desde el contrato
 *                     versionado, sin red.
 *   --check           comprueba que el contrato versionado y los tipos
 *                     generados están al día. Si la API está en vivo, compara
 *                     además el contrato publicado con el versionado.
 */
import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript'
import { assertContract, canonicalJson, contractPath, typesPath } from '../src/api/contract'

const defaultApiUrl = 'http://127.0.0.1:8080'

type Contract = Parameters<typeof openapiTS>[0]

/** Base de la API: variable de entorno `API_URL` o el valor local por defecto. */
export function apiUrl(): string {
  return (process.env.API_URL ?? defaultApiUrl).replace(/\/+$/, '')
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
export async function fetchLiveContract(timeoutMs = 3000): Promise<Record<string, unknown>> {
  const destino = `${apiUrl()}/openapi.json`
  const respuesta = await fetch(destino, { signal: AbortSignal.timeout(timeoutMs) })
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

/** Escribe el archivo solo si cambia el contenido. */
export async function writeIfChanged(ruta: string, contenido: string): Promise<boolean> {
  const archivo = Bun.file(ruta)
  if (await archivo.exists()) {
    if ((await archivo.text()) === contenido) {
      return false
    }
  }
  await Bun.write(ruta, contenido)
  return true
}

function serializarContrato(contrato: Record<string, unknown>): string {
  return `${JSON.stringify(contrato, null, 2)}\n`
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
  const modo = parseMode(process.argv.slice(2))

  if (modo === 'live') {
    const contrato = await fetchLiveContract()
    await writeIfChanged(contractPath, serializarContrato(contrato))
    const tipos = await generateTypes(contrato)
    const cambiado = await writeIfChanged(typesPath, tipos)
    console.log(
      `contrato de ${apiUrl()} guardado en openapi.json; tipos ${cambiado ? 'actualizados' : 'sin cambios'} en src/api/schema.d.ts`,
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
  const tipos = await generateTypes(versionado)
  const actual = await Bun.file(typesPath).text()
  if (actual !== tipos) {
    console.error('src/api/schema.d.ts no coincide con el contrato versionado: ejecuta bun run gen:api')
    return 1
  }

  let enVivo: Record<string, unknown> | null = null
  try {
    enVivo = await fetchLiveContract()
  } catch (fallo) {
    console.log(`la API no está en vivo (${(fallo as Error).message}): se omite la comparación`)
  }
  if (enVivo && canonicalJson(enVivo) !== canonicalJson(versionado)) {
    console.error('el contrato publicado por la API difiere del versionado: ejecuta bun run gen:api')
    return 1
  }

  console.log('el contrato versionado y los tipos generados están al día')
  return 0
}

if (import.meta.main) {
  process.exit(await main())
}
