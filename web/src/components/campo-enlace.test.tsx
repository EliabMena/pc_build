import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CampoEnlace } from './campo-enlace'

test('muestra el enlace completo en un campo de solo lectura', () => {
  const html = renderToStaticMarkup(
    createElement(CampoEnlace, { enlace: 'https://pc.example/configuracion/abc' }),
  )

  expect(html).toContain('https://pc.example/configuracion/abc')
  expect(html.toLowerCase()).toContain('readonly')
  expect(html).toContain('aria-label="Enlace de la configuración"')
})
