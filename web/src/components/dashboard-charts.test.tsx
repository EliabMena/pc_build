import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { GraficasDashboard } from './dashboard-charts'

type DashboardReport = components['schemas']['DashboardReport']

function informe(parcial: Partial<DashboardReport> = {}): DashboardReport {
  return {
    budget_ranges: [
      { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 12 },
      { label: '500 a 999 USD', min_price: 500, max_price: 1000, configurations: 7 },
      { label: '1000 a 1499 USD', min_price: 1000, max_price: 1500, configurations: 0 },
    ],
    compatibility_errors: [],
    data_coverage: {
      direct: 4,
      estimated: 3,
      extrapolated: 2,
      insufficient: 1,
      total: 10,
    },
    most_queried_games: [],
    most_selected_components: [],
    notes: [],
    ...parcial,
  }
}

function sinCobertura(): DashboardReport {
  return informe({
    data_coverage: {
      direct: 0,
      estimated: 0,
      extrapolated: 0,
      insufficient: 0,
      total: 0,
    },
  })
}

test('las gráficas muestran etiqueta y valor, no solo color', () => {
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: informe() }))

  expect(html).toContain('Presupuestos observados')
  expect(html).toContain('Menos de 500 USD')
  expect(html).toContain('12')
  expect(html).toContain('Cobertura de los FPS')
  expect(html).toContain('Directos')
  expect(html).toContain('Extrapolados')
  expect(html).toContain('Sin datos')
  expect(html).toContain('aria-hidden="true"')
})

test('cada gráfica vacía identifica solo su métrica, sin mensaje global', () => {
  const vacio = informe({
    budget_ranges: [
      { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 0 },
    ],
    data_coverage: {
      direct: 0,
      estimated: 0,
      extrapolated: 0,
      insufficient: 0,
      total: 0,
    },
  })
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: vacio }))

  expect(html).toContain('Presupuestos observados')
  expect(html).toContain('Todavía no hay configuraciones guardadas en ninguna banda.')
  expect(html).toContain('Cobertura de los FPS')
  expect(html).toContain('Todavía no hay consultas de FPS para clasificar por origen.')
  expect(html).not.toContain('Todavía no hay datos para graficar.')
  expect(html).not.toContain('<svg')
})

test('un vacío no oculta los datos de la otra gráfica', () => {
  const parcial = informe({
    budget_ranges: [
      { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 0 },
    ],
  })
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: parcial }))

  expect(html).toContain('Todavía no hay configuraciones guardadas en ninguna banda.')
  expect(html).toContain('Directos')
  expect(html).toContain('Extrapolados')
  expect(html).not.toContain('Todavía no hay datos para graficar.')
})

test('los encabezados de las gráficas usan title-md, no label-lg', () => {
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: informe() }))
  const encabezados = [...html.matchAll(/<h2[^>]*class="([^"]*)"[^>]*>([^<]*)<\/h2>/g)]

  expect(encabezados).toHaveLength(2)
  for (const [, clases, texto] of encabezados) {
    expect(clases).toContain('text-title-md')
    expect(clases).not.toContain('text-label-lg')
    expect(texto.trim()).not.toBe('')
  }
})

test('sin consultas de FPS no dibuja barras de cobertura', () => {
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: sinCobertura() }))

  expect(html).toContain('Todavía no hay consultas de FPS para clasificar por origen.')
  expect(html).toContain('Presupuestos observados')
  expect(html).toContain('Menos de 500 USD')
})
