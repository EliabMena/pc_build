import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AgregarPorEnlace } from './agregar-por-enlace'

test('ofrece pegar enlaces guardados en lugar del parámetro técnico', () => {
  const html = renderToStaticMarkup(
    createElement(AgregarPorEnlace, { alAgregar: () => undefined }),
  )

  expect(html).toContain('Enlaces guardados')
  expect(html).toContain('Pega')
  expect(html).toContain('Agregar a la comparación')
  expect(html).toContain('máximo tres')
  expect(html).not.toContain('parámetro ids')
})

test('el modo compacto conserva etiqueta y acción propias sin textarea', () => {
  const html = renderToStaticMarkup(
    createElement(AgregarPorEnlace, {
      compacto: true,
      etiqueta: 'Enlaces guardados',
      textoBoton: 'Agregar a la comparación',
      alAgregar: () => undefined,
    }),
  )

  expect(html).toContain('Enlaces guardados')
  expect(html).toContain('Agregar a la comparación')
  expect(html).toContain('máximo tres')
  expect(html).not.toContain('<textarea')
})
