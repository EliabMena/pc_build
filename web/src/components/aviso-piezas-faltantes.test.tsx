import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AvisoPiezasFaltantes } from './aviso-piezas-faltantes'

test('destaca las piezas que faltan y ofrece completarlas en el armador', () => {
  const html = renderToStaticMarkup(
    createElement(AvisoPiezasFaltantes, { faltantes: ['cpu', 'gpu'] }),
  )

  expect(html).toContain('Faltan piezas para estimar los FPS')
  expect(html).toContain('Procesador y Tarjeta gráfica')
  expect(html).toContain('href="/armador"')
  expect(html).toContain('Completar en el armador')
})

test('con una sola pieza faltante la nombra sin agregar otras', () => {
  const html = renderToStaticMarkup(
    createElement(AvisoPiezasFaltantes, { faltantes: ['gpu'] }),
  )

  expect(html).toContain('Falta:')
  expect(html).toContain('Tarjeta gráfica')
  expect(html).not.toContain('Procesador')
})

test('sin piezas faltantes no muestra el aviso', () => {
  const html = renderToStaticMarkup(
    createElement(AvisoPiezasFaltantes, { faltantes: [] }),
  )

  expect(html).toBe('')
})
