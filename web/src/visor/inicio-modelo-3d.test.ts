import { expect, test } from 'bun:test'
import { detalleRepresentativo, segundosTranscurridos } from './inicio-modelo-3d'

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
