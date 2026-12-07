import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertContract,
  canonicalJson,
  contractDigest,
  parseContractLock,
  serializeContractLock,
  writeIfChanged,
} from './contract'

const contratoMinimo = {
  openapi: '3.1.0',
  info: { title: 'prueba', version: '0.0.0' },
  paths: {},
}

const temporales: string[] = []

afterEach(async () => {
  for (const ruta of temporales.splice(0)) {
    await rm(ruta, { recursive: true, force: true })
  }
})

describe('contrato OpenAPI', () => {
  it('acepta un contrato OpenAPI 3 con rutas', () => {
    expect(() => assertContract(contratoMinimo)).not.toThrow()
  })

  it('rechaza documentos que no son objetos', () => {
    expect(() => assertContract(null)).toThrow('el contrato no es un objeto JSON')
    expect(() => assertContract([contratoMinimo])).toThrow('el contrato no es un objeto JSON')
  })

  it('rechaza contratos que no declaran OpenAPI 3', () => {
    expect(() => assertContract({ openapi: '2.0', paths: {} })).toThrow('OpenAPI 3')
    expect(() => assertContract({ paths: {} })).toThrow('OpenAPI 3')
  })

  it('rechaza contratos sin rutas', () => {
    expect(() => assertContract({ openapi: '3.1.0' })).toThrow('no declara rutas')
  })
})

describe('huella del contrato', () => {
  it('canoniza las claves sin importar su orden', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }))
  })

  it('calcula la misma huella aunque cambie el orden de las claves', async () => {
    const uno = await contractDigest({ a: 2, b: { c: 1, d: 3 } })
    const otro = await contractDigest({ b: { d: 3, c: 1 }, a: 2 })
    expect(uno).toBe(otro)
    expect(uno).toMatch(/^[0-9a-f]{64}$/)
  })

  it('cambia la huella cuando cambia el contenido', async () => {
    const original = await contractDigest({ a: 1 })
    const modificado = await contractDigest({ a: 2 })
    expect(original).not.toBe(modificado)
  })

  it('serializa y lee la huella registrada', () => {
    const texto = serializeContractLock('abc123')
    expect(parseContractLock(texto)).toEqual({ contract: 'openapi.json', digest: 'abc123' })
  })

  it('devuelve null si la huella no es un JSON válido o está incompleta', () => {
    expect(parseContractLock('{')).toBeNull()
    expect(parseContractLock('{}')).toBeNull()
    expect(parseContractLock('{"digest":""}')).toBeNull()
  })
})

describe('escritura idempotente', () => {
  it('solo escribe cuando el contenido cambia', async () => {
    const carpeta = await mkdtemp(join(tmpdir(), 'pc-builder-contract-'))
    temporales.push(carpeta)
    const archivo = join(carpeta, 'archivo.txt')

    expect(await writeIfChanged(archivo, 'uno')).toBe(true)
    expect(await writeIfChanged(archivo, 'uno')).toBe(false)
    expect(await writeIfChanged(archivo, 'dos')).toBe(true)
  })

  it('no reescribe si solo cambian los saltos de línea (CRLF en Windows)', async () => {
    const carpeta = await mkdtemp(join(tmpdir(), 'pc-builder-contract-'))
    temporales.push(carpeta)
    const archivo = join(carpeta, 'archivo.txt')
    await Bun.write(archivo, 'uno\r\ndos\r\n')

    expect(await writeIfChanged(archivo, 'uno\ndos\n')).toBe(false)
    expect(await Bun.file(archivo).text()).toBe('uno\r\ndos\r\n')
  })
})
