import { describe, expect, it } from 'bun:test'
import { isApiConnected } from './health'

describe('estado de la API', () => {
  it('conecta cuando la API y la base están en ok', () => {
    expect(isApiConnected({ status: 'ok', database: 'ok' })).toBe(true)
  })

  it('no conecta cuando la base falla', () => {
    expect(isApiConnected({ status: 'degraded', database: 'error' })).toBe(false)
  })

  it('no conecta con una respuesta inválida', () => {
    expect(isApiConnected(null)).toBe(false)
    expect(isApiConnected('ok')).toBe(false)
  })
})
