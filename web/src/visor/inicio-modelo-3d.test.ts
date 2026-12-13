import { expect, test } from 'bun:test'
import { detalleRepresentativo, distanciaMontajeInicio, segundosTranscurridos } from './inicio-modelo-3d'

test('conserva piezas sin ID distintas y deduplica IDs repetidos', () => {
  const piezas = [
    { pieza: { componenteId: undefined, nombre: 'Primera' } },
    { pieza: { componenteId: undefined, nombre: 'Segunda' } },
    { pieza: { componenteId: 5, nombre: 'Original' } },
    { pieza: { componenteId: 5, nombre: 'Repetida' } },
  ]
  expect(detalleRepresentativo(piezas).map(({ pieza }) => pieza.nombre)).toEqual(['Primera', 'Segunda', 'Original'])
})

test('un fotograma lento conserva el tiempo real sin acelerar tras pausa', () => {
  expect(segundosTranscurridos(1000, 2500)).toBe(1.5)
  expect(segundosTranscurridos(null, 2500)).toBe(0)
})

test('el encuadre arranca en la vista amplia del despiezado', () => {
  expect(distanciaMontajeInicio(100, 20, 0)).toBe(100)
  expect(distanciaMontajeInicio(100, 40, -3)).toBe(100)
})

test('el acercamiento nunca recorta: respeta la distancia que pide el armado', () => {
  expect(distanciaMontajeInicio(100, 95, 1)).toBeCloseTo(95)
  expect(distanciaMontajeInicio(100, 100, 0.5)).toBeCloseTo(100)
})

test('el acercamiento es sutil: no baja del 85 % del encuadre amplio', () => {
  expect(distanciaMontajeInicio(100, 20, 1)).toBeCloseTo(85)
  expect(distanciaMontajeInicio(100, 20, 9)).toBeCloseTo(85)
})

test('el acercamiento baja sin saltos y se mantiene entre ambos encuadres', () => {
  const distancias = [0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => distanciaMontajeInicio(100, 40, p))
  expect(distancias[0]).toBe(100)
  expect(distancias.at(-1)).toBeCloseTo(85)
  distancias.slice(1).forEach((distancia, indice) => expect(distancia).toBeLessThanOrEqual(distancias[indice]!))
  distancias.forEach((distancia) => expect(distancia).toBeGreaterThanOrEqual(85))
})

