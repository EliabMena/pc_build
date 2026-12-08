import { describe, expect, test } from 'bun:test'
import { desenvolver, mensajeDeConexion, mensajeDeError } from './errors'

describe('desenvolver resultados de la API', () => {
  test('devuelve los datos cuando la operación salió bien', () => {
    expect(desenvolver({ ok: true, data: 42 })).toBe(42)
  })

  test('lanza el mensaje en español cuando la API falló', () => {
    expect(() => desenvolver({ ok: false, message: 'La configuración no existe' })).toThrow(
      'La configuración no existe',
    )
  })
})

describe('mensajes de error', () => {
  test('conserva el mensaje entendible de la API', () => {
    expect(mensajeDeError(new Error('La configuración no existe'))).toBe(
      'La configuración no existe',
    )
  })

  test('un fallo de red se explica como problema de conexión', () => {
    expect(mensajeDeError(new Error('fetch failed'))).toContain('No se pudo conectar con la API')
    expect(mensajeDeError(new Error('The operation was aborted'))).toContain(
      'No se pudo conectar con la API',
    )
  })

  test('la falta de API_URL se informa como configuración', () => {
    expect(mensajeDeConexion(new Error('falta API_URL: configura la URL base de la API'))).toContain(
      'no tiene configurada la dirección de la API',
    )
  })

  test('un fallo sin mensaje usa un texto genérico', () => {
    expect(mensajeDeError(undefined)).toBe(
      'No se pudo completar la solicitud. Inténtalo de nuevo.',
    )
  })
})
