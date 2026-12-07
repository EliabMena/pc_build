import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  comprobarContrato,
  fetchLiveContract,
  generateTypes,
  regenerar,
  type OpcionesComprobacion,
  type Peticion,
} from '../../scripts/generate-api-client'
import { canonicalJson, contractDigest, serializarContractLock } from './contract'

/** Contrato mínimo con la forma que publica la API. */
function contratoMinimo(version = '0.1.0'): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: { title: 'API de PC Builder', version },
    paths: {
      '/health': {
        get: {
          tags: ['salud'],
          summary: 'Estado del servicio',
          responses: {
            '200': {
              description: 'Servicio disponible',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/Health' } },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        Health: {
          type: 'object',
          description: 'Estado del servicio y de la base de datos',
          required: ['status', 'database'],
          properties: {
            status: { type: 'string', description: 'Estado del servicio' },
            database: { type: 'string', description: 'Estado de la base de datos' },
          },
        },
      },
    },
  }
}

/** Opciones de comprobación con todo en orden: contrato, tipos y huella. */
async function opciones(
  cambios: Partial<OpcionesComprobacion> = {},
): Promise<OpcionesComprobacion> {
  const versionado = contratoMinimo()
  return {
    versionado,
    fetchEnVivo: async () => versionado,
    apiConfigurada: true,
    offline: false,
    tiposActuales: await generateTypes(versionado),
    digestRegistrado: await contractDigest(versionado),
    ...cambios,
  }
}

/** Petición falsa que responde con un JSON dado. */
function peticionJson(cuerpo: unknown, estado = 200): Peticion {
  return async () =>
    new Response(JSON.stringify(cuerpo), {
      status: estado,
      headers: { 'content-type': 'application/json' },
    })
}

describe('comprobación del contrato del cliente tipado', () => {
  it('falla si la API configurada no responde', async () => {
    const resultado = await comprobarContrato(
      await opciones({
        fetchEnVivo: async () => {
          throw new Error('conexión rechazada')
        },
      }),
    )

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('API_URL')
    expect(resultado.errores.join(' ')).toContain('conexión rechazada')
  })

  it('falla si la API devuelve un error', async () => {
    const resultado = await comprobarContrato(
      await opciones({
        fetchEnVivo: async () => {
          throw new Error('la API respondió 500 en http://127.0.0.1:8080/openapi.json')
        },
      }),
    )

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('500')
  })

  it('falla si no hay API configurada y tampoco responde la de por defecto', async () => {
    const resultado = await comprobarContrato(
      await opciones({
        apiConfigurada: false,
        fetchEnVivo: async () => {
          throw new Error('conexión rechazada')
        },
      }),
    )

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('API_URL')
    expect(resultado.errores.join(' ')).toContain('check:api:offline')
  })

  it('falla si el contrato publicado por la API difiere del versionado', async () => {
    const resultado = await comprobarContrato(
      await opciones({ fetchEnVivo: async () => contratoMinimo('0.2.0') }),
    )

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('difiere')
  })

  it('pasa cuando el contrato publicado coincide con el versionado', async () => {
    const resultado = await comprobarContrato(await opciones())

    expect(resultado.codigo).toBe(0)
    expect(resultado.errores).toEqual([])
    expect(resultado.lineas.join(' ')).toContain('coincide con el versionado')
  })

  it('en modo offline explícito no pregunta a ninguna API', async () => {
    let llamadas = 0
    const resultado = await comprobarContrato(
      await opciones({
        offline: true,
        fetchEnVivo: async () => {
          llamadas += 1
          throw new Error('no debería preguntar a la API')
        },
      }),
    )

    expect(resultado.codigo).toBe(0)
    expect(llamadas).toBe(0)
    expect(resultado.lineas.join(' ')).toContain('offline')
  })

  it('falla si los tipos generados no coinciden con el contrato', async () => {
    const resultado = await comprobarContrato(
      await opciones({ tiposActuales: '// tipos desactualizados\n' }),
    )

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('schema.d.ts')
  })

  it('falla si la huella registrada no corresponde al contrato versionado', async () => {
    const resultado = await comprobarContrato(
      await opciones({ digestRegistrado: '0'.repeat(64) }),
    )

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('huella')
  })

  it('falla si falta la huella registrada del contrato', async () => {
    const resultado = await comprobarContrato(await opciones({ digestRegistrado: null }))

    expect(resultado.codigo).toBe(1)
    expect(resultado.errores.join(' ')).toContain('openapi.lock.json')
  })
})

describe('lectura del contrato publicado por la API', () => {
  it('trae el contrato cuando la API responde', async () => {
    let destino = ''
    const pedir: Peticion = async (url) => {
      destino = url
      return new Response(JSON.stringify(contratoMinimo()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    const contrato = await fetchLiveContract(1000, pedir)

    expect(destino.endsWith('/openapi.json')).toBe(true)
    expect(canonicalJson(contrato)).toBe(canonicalJson(contratoMinimo()))
  })

  it('falla si la API responde con error', async () => {
    const pedir = peticionJson({ detalle: 'error interno' }, 500)

    await expect(fetchLiveContract(1000, pedir)).rejects.toThrow('500')
  })

  it('falla si el documento no es un contrato OpenAPI 3', async () => {
    const pedir = peticionJson({ openapi: '2.0', paths: {} })

    await expect(fetchLiveContract(1000, pedir)).rejects.toThrow('OpenAPI 3')
  })
})

describe('regeneración del cliente tipado', () => {
  it('escribe contrato, tipos y huella, y no reescribe si nada cambia', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pc-builder-web-'))
    try {
      const rutas = {
        contrato: join(dir, 'openapi.json'),
        tipos: join(dir, 'schema.d.ts'),
        huella: join(dir, 'openapi.lock.json'),
      }
      const contrato = contratoMinimo()

      const primera = await regenerar(rutas, contrato)

      expect(primera.contratoCambiado).toBe(true)
      expect(primera.tiposCambiados).toBe(true)
      expect(primera.huellaCambiada).toBe(true)
      expect(primera.huella).toBe(await contractDigest(contrato))
      expect(await Bun.file(rutas.tipos).text()).toBe(await generateTypes(contrato))
      expect(await Bun.file(rutas.huella).text()).toBe(serializarContractLock(primera.huella))

      const segunda = await regenerar(rutas, contrato)

      expect(segunda.contratoCambiado).toBe(false)
      expect(segunda.tiposCambiados).toBe(false)
      expect(segunda.huellaCambiada).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('actualiza la huella cuando la API publica otro contrato', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pc-builder-web-'))
    try {
      const rutas = {
        contrato: join(dir, 'openapi.json'),
        tipos: join(dir, 'schema.d.ts'),
        huella: join(dir, 'openapi.lock.json'),
      }
      await regenerar(rutas, contratoMinimo('0.1.0'))
      const huellaAntes = await contractDigest(contratoMinimo('0.1.0'))

      const resultado = await regenerar(rutas, contratoMinimo('0.2.0'))
      const huellaDespues = await contractDigest(contratoMinimo('0.2.0'))

      expect(resultado.huellaCambiada).toBe(true)
      expect(resultado.huella).toBe(huellaDespues)
      expect(resultado.huella).not.toBe(huellaAntes)
      expect(await Bun.file(rutas.huella).text()).toContain(huellaDespues)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
