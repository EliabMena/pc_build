import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { EstadoVacioComparacion } from './estado-vacio-comparacion'

test('explica la secuencia para crear o pegar enlaces sin perder la entrada existente', () => {
  const html = renderToStaticMarkup(
    createElement(EstadoVacioComparacion, {
      alAgregar: () => undefined,
      accionCrear: createElement('a', { href: '/armador' }, 'Crear configuración'),
    }),
  )

  expect(html).toContain('Compara configuraciones guardadas')
  expect(html).toContain('01')
  expect(html).toContain('Crear una configuración')
  expect(html).toContain('href="/armador"')
  expect(html).toContain('02')
  expect(html).toContain('Pegar enlaces guardados')
  expect(html).toContain('Enlaces guardados')
  expect(html).toContain('Agregar a la comparación')
  expect(html).not.toContain('<textarea')
  expect(html).not.toContain('Aún no hay configuraciones para comparar')
})
