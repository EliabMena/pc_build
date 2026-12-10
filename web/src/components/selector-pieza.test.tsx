import { expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { queryKeys } from '../api/queries'
import type { components } from '../api/schema'
import { filtrosSelector, SelectorPieza } from './selector-pieza'

type ComponentSummary = components['schemas']['ComponentSummary']

const procesador: ComponentSummary = {
  id: 187,
  category: 'cpu',
  brand: 'AMD',
  name: 'AMD 2650',
  reference_price: 129.9,
  model_key: 'cpu_amd',
}

const procesadorNuevo: ComponentSummary = {
  id: 657,
  category: 'cpu',
  brand: 'AMD',
  name: 'AMD 3850',
  reference_price: null,
  model_key: 'cpu_amd_nuevo',
}

function renderizar(piezaActualId?: number, items: ComponentSummary[] = [procesador, procesadorNuevo]) {
  const cliente = new QueryClient()
  cliente.setQueryData(queryKeys.catalogo(filtrosSelector('cpu', '', 1)), {
    items,
    total: items.length,
    page: 1,
    page_size: 8,
  })

  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(SelectorPieza, {
        categoria: 'cpu',
        piezaActualId,
        alCerrar: () => {},
        alElegir: () => {},
      }),
    ),
  )
}

test('el selector es un diálogo modal con título y búsqueda etiquetada', () => {
  const html = renderizar()

  expect(html).toContain('role="dialog"')
  expect(html).toContain('aria-modal="true"')
  expect(html).toContain('aria-labelledby=')
  expect(html).toContain('Elegir procesador')
  expect(html).toContain('Buscar procesador')
  expect(html).toContain('Cerrar')
})

test('al cambiar una pieza el título lo indica y marca la pieza actual', () => {
  const html = renderizar(187)

  expect(html).toContain('Cambiar procesador')
  expect(html).toContain('Pieza actual')
  expect(html).toContain('disabled')
})

test('muestra las piezas de la categoría con su precio', () => {
  const html = renderizar()

  expect(html).toContain('AMD 2650')
  expect(html).toContain('AMD 3850')
  expect(html).toContain('$129.90')
  expect(html).toContain('Sin precio')
})

test('sin resultados explica que no hay piezas y permite cerrar', () => {
  const html = renderizar(undefined, [])

  expect(html).toContain('No encontramos piezas')
  expect(html).toContain('Cerrar')
})
