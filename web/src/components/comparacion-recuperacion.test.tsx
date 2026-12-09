import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AccionesComparacion, RecuperacionComparacion } from './comparacion-recuperacion'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

test('el error permite quitar el enlace fallido y pegar uno corregido', () => {
  const html = renderToStaticMarkup(
    createElement(RecuperacionComparacion, {
      ids: [A, B],
      maximo: 3,
      fallida: 1,
      error: new Error('No encontrado'),
      alQuitar: () => undefined,
      alAgregar: () => undefined,
      alReintentar: () => undefined,
    }),
  )

  expect(html).toContain('Quitar configuración 1')
  expect(html).toContain('Quitar configuración 2')
  expect(html).toContain('La configuración 2 no está disponible')
  expect(html).toContain('Reintentar')
  expect(html).toContain('Agregar otra configuración por enlace')
})

test('con el máximo alcanzado no ofrece otra entrada de enlace', () => {
  const html = renderToStaticMarkup(
    createElement(AccionesComparacion, {
      ids: [A, B, C],
      maximo: 3,
      alQuitar: () => undefined,
      alAgregar: () => undefined,
    }),
  )

  expect(html).toContain('Quitar configuración 3')
  expect(html).not.toContain('Agregar otra configuración por enlace')
})

test('bajo el máximo ofrece pegar otro enlace', () => {
  const html = renderToStaticMarkup(
    createElement(AccionesComparacion, {
      ids: [A],
      maximo: 3,
      alQuitar: () => undefined,
      alAgregar: () => undefined,
    }),
  )

  expect(html).toContain('Quitar configuración 1')
  expect(html).toContain('Agregar otra configuración por enlace')
})
