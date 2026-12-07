import { describe, expect, it } from 'bun:test'
import type { components } from './schema'
import { createApiClient } from './client'

function respuestaJson(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json' },
  })
}

describe('cliente tipado de la API', () => {
  it('pide la salud en la ruta del contrato', async () => {
    let peticion: Request | undefined
    const api = createApiClient('http://api.local', {
      fetch: async (entrada) => {
        peticion = entrada
        return respuestaJson({ status: 'ok', database: 'ok' })
      },
    })

    const { data, error } = await api.GET('/health')

    expect(error).toBeUndefined()
    expect(data).toEqual({ status: 'ok', database: 'ok' })
    expect(peticion?.method).toBe('GET')
    expect(peticion?.url).toBe('http://api.local/health')
  })

  it('devuelve el error cuando la base de datos no está disponible', async () => {
    const api = createApiClient('http://api.local', {
      fetch: async () => respuestaJson({ status: 'degraded', database: 'error' }, 503),
    })

    const { data, error } = await api.GET('/health')

    expect(data).toBeUndefined()
    expect(error).toEqual({ status: 'degraded', database: 'error' })
  })

  it('los datos tienen la forma declarada en el contrato', async () => {
    const api = createApiClient('http://api.local', {
      fetch: async () => respuestaJson({ status: 'ok', database: 'ok' }),
    })

    const { data } = await api.GET('/health')
    const salud: components['schemas']['Health'] | undefined = data

    expect(salud?.status).toBe('ok')
    expect(salud?.database).toBe('ok')
  })
})
