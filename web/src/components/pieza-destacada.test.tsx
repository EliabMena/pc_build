import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { PiezaDestacada } from './pieza-destacada'

type ComponentSummary = components['schemas']['ComponentSummary']

function gpu(parcial: Partial<ComponentSummary> = {}): ComponentSummary {
  return {
    id: 1,
    category: 'gpu',
    brand: 'ASUS',
    name: 'GeForce RTX 5070',
    reference_price: 599,
    model_key: 'gpu',
    key_specs: [
      { field: 'chip_manufacturer', value: 'nvidia' },
      { field: 'length_mm', value: 300 },
      { field: 'power_consumption_w', value: 250 },
    ],
    ...parcial,
  }
}

test('dos piezas con el mismo nombre y precios distintos muestran sus datos reales distintos', () => {
  const html = renderToStaticMarkup(
    createElement(
      'ul',
      null,
      createElement('li', null, createElement(PiezaDestacada, { pieza: gpu() })),
      createElement(
        'li',
        null,
        createElement(PiezaDestacada, {
          pieza: gpu({
            id: 2,
            reference_price: 649,
            key_specs: [
              { field: 'chip_manufacturer', value: 'nvidia' },
              { field: 'length_mm', value: 320 },
              { field: 'power_consumption_w', value: 300 },
            ],
          }),
        }),
      ),
    ),
  )

  expect(html).toContain('$599.00')
  expect(html).toContain('$649.00')
  expect(html).toContain('300 mm')
  expect(html).toContain('320 mm')
  expect(html).toContain('250 W')
  expect(html).toContain('300 W')
})

test('sin especificaciones clave no dibuja filas vacías ni inventa valores', () => {
  const html = renderToStaticMarkup(
    createElement(PiezaDestacada, { pieza: gpu({ key_specs: [] }) }),
  )

  expect(html).toContain('GeForce RTX 5070')
  expect(html).toContain('$599.00')
  expect(html).not.toContain('Especificaciones clave')
  expect(html).not.toContain('Chip')
})

test('sin precio lo dice en lugar de mostrar cero', () => {
  const html = renderToStaticMarkup(
    createElement(PiezaDestacada, { pieza: gpu({ reference_price: null }) }),
  )

  expect(html).toContain('Sin precio')
  expect(html).not.toContain('$0')
})
