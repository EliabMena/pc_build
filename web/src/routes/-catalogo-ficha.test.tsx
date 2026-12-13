import { expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { queryKeys } from '../api/queries'
import type { components } from '../api/schema'
import { FichaPieza } from '../routes/catalogo'

type ComponentDetail = components['schemas']['ComponentDetail']

const pieza: ComponentDetail = {
  id: 187,
  category: 'cpu',
  brand: 'AMD',
  name: 'AMD 2650',
  reference_price: 129.9,
  model_key: 'cpu_amd',
  specs: { socket: 'AM5', tdp_w: 105, integrated_graphics: 'Radeon' },
  power_connectors: [],
  missing_fields: ['integrated_graphics'],
  completeness: { present: 3, total: 5 },
}

function renderizar(detalle: ComponentDetail = pieza): string {
  const cliente = new QueryClient()
  cliente.setQueryData(queryKeys.componente(detalle.id), detalle)

  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(FichaPieza, {
        id: detalle.id,
        alCerrar: () => {},
        alAgregar: () => {},
      }),
    ),
  )
}

test('la ficha muestra la completitud que publica la API', () => {
  const html = renderizar()

  expect(html).toContain('AMD 2650')
  expect(html).toContain('3/5')
  expect(html).toContain('Completitud de datos: 3 de 5 campos requeridos presentes')
})
