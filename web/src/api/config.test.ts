import { describe, expect, it } from 'bun:test'
import { resolveApiBaseUrl } from './config'

describe('URL base de la API', () => {
  it('toma API_URL del entorno y quita las barras finales', () => {
    expect(resolveApiBaseUrl({ API_URL: 'https://api.ejemplo.test/' })).toBe(
      'https://api.ejemplo.test',
    )
  })

  it('falla si API_URL no está configurada', () => {
    expect(() => resolveApiBaseUrl({})).toThrow('falta API_URL')
  })

  it('falla si API_URL está vacía', () => {
    expect(() => resolveApiBaseUrl({ API_URL: '   ' })).toThrow('falta API_URL')
  })

  it('rechaza valores que no son una URL http o https', () => {
    expect(() => resolveApiBaseUrl({ API_URL: 'api.ejemplo.test' })).toThrow('API_URL debe ser')
    expect(() => resolveApiBaseUrl({ API_URL: 'ftp://api.ejemplo.test' })).toThrow('API_URL debe ser')
  })
})
