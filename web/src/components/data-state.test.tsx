import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { EstadoCargando } from './data-state'

test('representa la carga con un punto, no con un spinner', () => {
  const html = renderToStaticMarkup(createElement(EstadoCargando))

  expect(html).toContain('size-2 shrink-0 rounded-full bg-primary')
  expect(html).not.toContain('animate-spin')
})
