import { describe, expect, it } from 'bun:test'
import { createApiClient } from './client'

describe('cliente tipado de la API', () => {
  it('consulta /health en la URL base configurada', async () => {
    const peticiones: Request[] = []
    const cliente = createApiClient('https://api.ejemplo.test', {
      fetch: async (peticion) => {
        peticiones.push(peticion)
        return Response.json({ status: 'ok', database: 'ok' })
      },
    })

    const { data, error } = await cliente.GET('/health')

    expect(error).toBeUndefined()
    expect(data).toEqual({ status: 'ok', database: 'ok' })
    expect(peticiones).toHaveLength(1)
    expect(peticiones[0]?.url).toBe('https://api.ejemplo.test/health')
  })

  it('no duplica la barra cuando la URL base termina en /', async () => {
    let url = ''
    const cliente = createApiClient('https://api.ejemplo.test/', {
      fetch: async (peticion) => {
        url = peticion.url
        return Response.json({ status: 'ok', database: 'ok' })
      },
    })

    await cliente.GET('/health')

    expect(url).toBe('https://api.ejemplo.test/health')
  })

  it('expone el cuerpo tipado de error si la base no está disponible', async () => {
    const cliente = createApiClient('https://api.ejemplo.test', {
      fetch: async () =>
        Response.json({ status: 'degraded', database: 'error' }, { status: 503 }),
    })

    const { data, error } = await cliente.GET('/health')

    expect(data).toBeUndefined()
    expect(error).toEqual({ status: 'degraded', database: 'error' })
  })

  it('aborta la petición si la API no responde dentro del límite', async () => {
    let signalRecibida: AbortSignal | undefined
    const cliente = createApiClient('https://api.ejemplo.test', {
      timeoutMs: 20,
      fetch: (peticion) => {
        signalRecibida = peticion.signal
        return new Promise<Response>((_, rechazar) => {
          peticion.signal.addEventListener('abort', () => rechazar(peticion.signal.reason))
        })
      },
    })

    await expect(cliente.GET('/health')).rejects.toBeDefined()
    expect(signalRecibida?.aborted).toBe(true)
  })

  it('conserva la señal del llamador junto al límite de tiempo', async () => {
    const control = new AbortController()
    let signalRecibida: AbortSignal | undefined
    const cliente = createApiClient('https://api.ejemplo.test', {
      timeoutMs: 5000,
      fetch: (peticion) => {
        signalRecibida = peticion.signal
        return Promise.resolve(Response.json({ status: 'ok', database: 'ok' }))
      },
    })

    await cliente.GET('/health', { signal: control.signal })

    expect(signalRecibida).toBeDefined()
    expect(signalRecibida?.aborted).toBe(false)
    control.abort()
    expect(signalRecibida?.aborted).toBe(true)
  })
})
