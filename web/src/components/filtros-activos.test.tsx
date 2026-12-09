import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FiltrosActivos } from './filtros-activos'

test('cada filtro activo tiene objetivo táctil de 44 px y etiqueta accesible', () => {
  const html = renderToStaticMarkup(
    createElement(FiltrosActivos, {
      chips: [{ clave: 'marca', etiqueta: 'Marca: Vortex' }],
      alQuitar: () => undefined,
    }),
  )

  expect(html).toContain('min-h-11')
  expect(html).not.toContain('min-h-9')
  expect(html).toContain('aria-label="Quitar filtro Marca: Vortex"')
  expect(html).toContain('aria-label="Filtros activos"')
})

test('sin filtros activos no renderiza la lista', () => {
  const html = renderToStaticMarkup(
    createElement(FiltrosActivos, { chips: [], alQuitar: () => undefined }),
  )

  expect(html).toBe('')
})
