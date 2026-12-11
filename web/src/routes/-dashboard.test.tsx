import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { ContenidoDashboard } from './dashboard'

type DashboardReport = components['schemas']['DashboardReport']

function informe(parcial: Partial<DashboardReport> = {}): DashboardReport {
  return {
    budget_ranges: [
      { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 2 },
      { label: '3000 USD o más', min_price: 3000, max_price: null, configurations: 0 },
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

function sinDatos(): DashboardReport {
  return informe({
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
}

test('con piezas y errores presentes, los vacíos de gráficas son independientes', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoDashboard, {
      informe: {
        ...sinDatos(),
        compatibility_errors: [{ code: 'gpu_length', occurrences: 3, rule: 6 }],
        most_selected_components: [
          { category: 'gpu', component_id: 7, name: 'GeForce RTX 4070', selections: 5 },
        ],
      },
    }),
  )

  expect(html).toContain('Errores de compatibilidad')
  expect(html).toContain('Piezas más elegidas')
  expect(html).toContain('Todavía no hay configuraciones guardadas en ninguna banda.')
  expect(html).toContain('Todavía no hay consultas de FPS para clasificar por origen.')
  expect(html).not.toContain('Todavía no hay datos de uso')
})

test('los errores van antes que las piezas', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoDashboard, {
      informe: informe({
        compatibility_errors: [{ code: 'cpu_socket', occurrences: 2, rule: 1 }],
        most_selected_components: [
          { category: 'cpu', component_id: 3, name: 'Ryzen 7', selections: 4 },
        ],
      }),
    }),
  )

  expect(html.indexOf('Errores de compatibilidad')).toBeLessThan(
    html.indexOf('Piezas más elegidas'),
  )
})

test('los encabezados de sección usan title-md, no label-lg', () => {
  const html = renderToStaticMarkup(createElement(ContenidoDashboard, { informe: informe() }))
  const encabezados = [...html.matchAll(/<h2[^>]*class="([^"]*)"[^>]*>([^<]*)<\/h2>/g)]

  expect(encabezados.length).toBeGreaterThan(0)
  for (const [, clases, texto] of encabezados) {
    expect(clases).toContain('text-title-md')
    expect(clases).not.toContain('text-label-lg')
    expect(texto.trim()).not.toBe('')
  }
})

test('el resumen es un registro horizontal debajo de la cabecera', () => {
  const html = renderToStaticMarkup(createElement(ContenidoDashboard, { informe: informe() }))

  expect(html).not.toContain('<aside')
  expect(html).toMatch(/<dl class="[^"]*\bgrid\b[^"]*"/)
  expect(html.indexOf('Consultas de FPS')).toBeLessThan(
    html.indexOf('Errores de compatibilidad'),
  )
})

test('los errores van antes que gráficas y piezas', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoDashboard, {
      informe: informe({
        compatibility_errors: [{ code: 'gpu_length', occurrences: 3, rule: 6 }],
      }),
    }),
  )
  const errores = html.indexOf('Errores de compatibilidad')

  expect(errores).toBeLessThan(html.indexOf('Presupuestos observados'))
  expect(errores).toBeLessThan(html.indexOf('Piezas más elegidas'))
})

test('con todas las métricas vacías aparece el vacío global', () => {
  const html = renderToStaticMarkup(createElement(ContenidoDashboard, { informe: sinDatos() }))

  expect(html).toContain('Todavía no hay datos de uso')
  expect(html).not.toContain('Todavía no hay configuraciones guardadas')
})

test('el resumen usa el total de consultas que publica la API', () => {
  const html = renderToStaticMarkup(createElement(ContenidoDashboard, { informe: informe() }))

  expect(html).toContain('Consultas de FPS')
  expect(html).toContain('10')
  expect(html).not.toContain('últimos')
  expect(html).not.toMatch(/\d+ %/)
})

test('los rankings no inventan gravedad ni periodos', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoDashboard, {
      informe: informe({
        compatibility_errors: [{ code: 'gpu_length', occurrences: 3, rule: 6 }],
      }),
    }),
  )

  expect(html).not.toContain('Gravedad')
  expect(html).not.toContain('días')
  expect(html).not.toContain('mes')
})
