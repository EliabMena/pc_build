import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PromoComparte } from './promo-comparte'

test('bloque promocional usa superficie semántica, no color de marca', () => {
  const html = renderToStaticMarkup(
    createElement(PromoComparte, {
      accion: createElement('button', { type: 'button' }, 'Crear mi configuración'),
    }),
  )

  expect(html).toContain('bg-inverse-surface')
  expect(html).toContain('text-inverse-on-surface')
  expect(html).toContain('Comparte tu configuración con un enlace.')
  expect(html).not.toContain('brand-')
  expect(html).not.toContain('text-white')
})
