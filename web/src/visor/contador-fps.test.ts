/**
 * Contador de cuadros del visor (spec 4.7).
 *
 * Comprueba el encendido por `?fps=1` y la tasa de la ventana deslizante. La
 * medición real con el navegador usa este mismo contador; aquí se deja escrito
 * su contrato, incluida la pausa (ventana vacía = 0).
 */
import { expect, test } from 'bun:test'
import { crearMedidorFps, fpsActivo, PARAMETRO_FPS } from './contador-fps'

test('el contador solo se enciende con fps=1', () => {
  expect(fpsActivo('?fps=1')).toBe(true)
  expect(fpsActivo('?a=1&fps=1')).toBe(true)
  expect(fpsActivo('?fps=0')).toBe(false)
  expect(fpsActivo('?fps=true')).toBe(false)
  expect(fpsActivo('?fs=1')).toBe(false)
  expect(fpsActivo('')).toBe(false)
  expect(PARAMETRO_FPS).toBe('fps')
})

test('sin dos muestras todavía no hay cifra', () => {
  const medidor = crearMedidorFps()
  expect(medidor.valor(0)).toBe(0)
  medidor.registrar(0)
  expect(medidor.valor(0)).toBeNull()
})

test('calcula la tasa real de una ventana de 60 Hz', () => {
  const medidor = crearMedidorFps()
  for (let cuadro = 0; cuadro < 61; cuadro += 1) {
    medidor.registrar(cuadro * (1000 / 60))
  }
  expect(medidor.valor(1000)).toBeCloseTo(60, 0)
})

test('una ventana vacía vale 0: el visor pausado no dibuja', () => {
  const medidor = crearMedidorFps()
  medidor.registrar(0)
  medidor.registrar(16.7)
  expect(medidor.valor(2000)).toBe(0)
})

test('las marcas viejas salen de la ventana y el reposo baja la tasa', () => {
  const medidor = crearMedidorFps(500)
  for (let cuadro = 0; cuadro < 31; cuadro += 1) {
    medidor.registrar(cuadro * (1000 / 60))
  }
  // A los 16 ms de la última marca la ventana conserva el último medio segundo.
  const tasa = medidor.valor(500 + 16)
  expect(tasa).not.toBeNull()
  expect(tasa!).toBeCloseTo(60, 0)
  // Diez segundos después no queda ninguna marca.
  expect(medidor.valor(10_500)).toBe(0)
})
