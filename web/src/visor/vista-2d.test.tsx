import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Vista2D } from './vista-2d'

test('sin WebGL la vista 2D lista las piezas con su ícono y categoría', () => {
  const html = renderToStaticMarkup(
    createElement(Vista2D, {
      piezas: [
        { nombre: 'Ryzen sintético', categoria: 'cpu' },
        { nombre: 'Tarjeta sintética', categoria: 'gpu' },
      ],
    }),
  )

  expect(html).toContain('Tu navegador no puede mostrar la vista 3D')
  expect(html).toContain('Ryzen sintético')
  expect(html).toContain('Procesador')
  expect(html).toContain('Tarjeta sintética')
  expect(html).toContain('Tarjeta gráfica')
  expect(html).toContain('aria-hidden="true"')
})

test('sin piezas la vista 2D lo dice sin inventar filas', () => {
  const html = renderToStaticMarkup(createElement(Vista2D, { piezas: [] }))

  expect(html).toContain('Todavía no elegiste piezas')
  expect(html).not.toContain('<li')
})
