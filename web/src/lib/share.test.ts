import { expect, test } from 'bun:test'
import { copiarEnlace } from './share'

test('clipboard rechazado devuelve fallo manejable', async () => {
  const resultado = await copiarEnlace('https://ejemplo.invalid/configuracion/abc', async () => {
    throw new Error('permiso denegado')
  })

  expect(resultado).toBe(false)
})
