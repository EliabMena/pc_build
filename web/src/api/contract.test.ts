import { describe, expect, it } from 'bun:test'
import { apiUrlConfigured, fetchLiveContract, generateTypes, readContractFile } from '../../scripts/generate-api-client'
import { canonicalJson, contractDigest, readContractLock, typesPath } from './contract'
import type { components, paths } from './schema'

interface RespuestaContrato {
  description: string
  content: Record<string, { schema: { $ref: string } }>
}

interface OperacionContrato {
  tags: string[]
  summary: string
  responses: Record<string, RespuestaContrato>
}

interface EsquemaContrato {
  type: string
  description: string
  required: string[]
  properties: Record<string, { type: string; description: string }>
}

interface DocumentoContrato {
  openapi: string
  info: { title: string; description: string; version: string }
  paths: Record<string, Record<string, OperacionContrato>>
  components: { schemas: Record<string, EsquemaContrato> }
  tags: { name: string; description: string }[]
}

function comoContrato(valor: unknown): DocumentoContrato {
  return valor as DocumentoContrato
}

describe('origen del contrato del cliente tipado', () => {
  it('es el contrato OpenAPI que publica la API', async () => {
    const contrato = comoContrato(await readContractFile())

    expect(contrato.openapi.startsWith('3.')).toBe(true)
    expect(contrato.info.title).toBe('API de PC Builder')
    expect(contrato.info.version).not.toBe('')
    expect(contrato.tags.map((etiqueta) => etiqueta.name)).toContain('salud')

    const salud = contrato.paths['/health']?.['get']
    expect(salud).toBeDefined()
    expect(salud?.responses['200']?.content['application/json']?.schema.$ref).toBe(
      '#/components/schemas/Health',
    )
    expect(salud?.responses['503']?.content['application/json']?.schema.$ref).toBe(
      '#/components/schemas/Health',
    )

    const errorBody = contrato.components.schemas['ErrorBody']
    expect(errorBody?.required).toEqual(['code', 'message'])
    expect(errorBody?.properties['code']?.type).toBe('string')
    expect(errorBody?.properties['message']?.type).toBe('string')

    const saludEsquema = contrato.components.schemas['Health']
    expect(saludEsquema?.required).toEqual(['status', 'database'])
    expect(saludEsquema?.properties['status']?.type).toBe('string')
    expect(saludEsquema?.properties['database']?.type).toBe('string')
  })

  it('la huella registrada la actualiza gen:api y encaja con el contrato versionado', async () => {
    // `bun run gen:api` regenera la huella junto al contrato: no hay una
    // huella fija escrita a mano en el código.
    const bloqueo = await readContractLock()
    const huella = await contractDigest(await readContractFile())

    expect(bloqueo).not.toBeNull()
    expect(bloqueo?.contract).toBe('openapi.json')
    expect(bloqueo?.digest).toBe(huella)
  })

  it('los tipos se regeneran igual a partir del contrato', async () => {
    const contrato = await readContractFile()
    const generado = await generateTypes(contrato)
    const versionado = await Bun.file(typesPath).text()

    expect(versionado).toBe(generado)
  })

  it('los tipos exponen las rutas y los esquemas del contrato', () => {
    const ruta: keyof paths = '/health'
    const salud: components['schemas']['Health'] = { status: 'ok', database: 'ok' }
    const error: components['schemas']['ErrorBody'] = { code: 'not_found', message: 'No se encontró.' }

    expect(ruta).toBe('/health')
    expect(salud.status).toBe('ok')
    expect(error.code).toBe('not_found')
  })

  it('coincide con el contrato publicado por la API en vivo', async () => {
    if (!apiUrlConfigured()) {
      // Sin API_URL no hay ninguna API que comparar: offline explícito.
      console.log('sin API_URL configurada: se omite la comparación con la API en vivo')
      return
    }

    const enVivo = await fetchLiveContract()

    expect(canonicalJson(enVivo)).toBe(canonicalJson(await readContractFile()))
  })
})
