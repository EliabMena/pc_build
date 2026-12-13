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
  key_specs: [
    { field: 'socket', value: 'AM5' },
    { field: 'tdp_w', value: 105 },
    { field: 'integrated_graphics', value: 'Radeon' },
  ],
}

const procesadorNuevo: ComponentSummary = {
  id: 657,
  category: 'cpu',
  brand: 'AMD',
  name: 'AMD 3850',
  reference_price: null,
  model_key: 'cpu_amd_nuevo',
  key_specs: [
    { field: 'socket', value: 'AM5' },
    { field: 'tdp_w', value: 65 },
  ],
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

test('muestra las piezas con sus especificaciones clave y precio', () => {
  const html = renderizar()

  expect(html).toContain('AMD 2650')
  expect(html).toContain('AMD 3850')
  expect(html).toContain('Socket')
  expect(html).toContain('AM5')
  expect(html).toContain('TDP')
  expect(html).toContain('105 W')
  expect(html).toContain('Gráficos')
  expect(html).toContain('$129.90')
})

test('un precio ausente usa la insignia Precio N/D y nunca $0', () => {
  const html = renderizar()

  expect(html).toContain('Precio N/D')
  expect(html).not.toContain('Sin precio')
  expect(html).not.toContain('$0.00')
})

test('cada pieza del modal muestra la completitud que publica la API', () => {
  const html = renderizar(undefined, [
    { ...procesador, completeness: { present: 4, total: 6 } },
  ])

  expect(html).toContain('4/6')
  expect(html).toContain('Completitud de datos: 4 de 6 campos requeridos presentes')
})

test('una respuesta sin key_specs se muestra sin chips', () => {
  const sinSpecs = {
    ...procesador,
    key_specs: undefined,
  } as unknown as ComponentSummary
  const html = renderizar(undefined, [sinSpecs])

  expect(html).toContain('AMD 2650')
  expect(html).not.toContain('Especificaciones clave')
})

test('el subtítulo del selector ocupa una sola línea', () => {
  const html = renderizar()

  expect(html).toContain('Datos y precios vienen del dataset.')
  expect(html).toContain('truncate')
})

test('sin resultados explica que no hay piezas y permite cerrar', () => {
  const html = renderizar(undefined, [])

  expect(html).toContain('No encontramos piezas')
  expect(html).toContain('Cerrar')
})
