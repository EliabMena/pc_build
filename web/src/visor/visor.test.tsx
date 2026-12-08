import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Visor } from './visor'

test('en el servidor el visor no renderiza la escena: solo prepara la carga', () => {
  const html = renderToStaticMarkup(
    createElement(Visor, { clave: 'case_midtower', piezas: [] }),
  )

  expect(html).toContain('Preparando el visor 3D')
  expect(html).toContain('role="status"')
  expect(html).not.toContain('<canvas')
  expect(html).not.toContain('Cargando visor 3D')
})
