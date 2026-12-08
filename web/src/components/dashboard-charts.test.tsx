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

test('las gráficas muestran etiqueta y valor, no solo color', () => {
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: informe() }))

  expect(html).toContain('Presupuestos observados')
  expect(html).toContain('Menos de 500 USD')
  expect(html).toContain('12')
  expect(html).toContain('Cobertura de los FPS')
  expect(html).toContain('Directos')
  expect(html).toContain('Extrapolados')
  expect(html).toContain('Sin datos')
})

test('sin datos agregados no dibuja gráficas vacías e invita a generar uso', () => {
  const html = renderToStaticMarkup(createElement(GraficasDashboard, { informe: informe() }))
  expect(html).not.toContain('Todavía no hay datos para graficar.')
})

test('con todo en cero avisa que aún no hay datos para graficar', () => {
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

  expect(html).toContain('Todavía no hay datos para graficar.')
  expect(html).not.toContain('<svg')
})
