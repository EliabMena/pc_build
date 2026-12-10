/** Resumen denso bajo la tabla de espacios (ui/l3). */
import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import type { CompatibilityReport } from '../lib/compatibilidad'
import { ResumenArmador } from './resumen-armador'

const RESUMEN = {
  total_price: 1240.5,
  price_complete: false,
  missing_prices: [{ component_id: 9, category: 'gpu', name: 'GeForce RTX 5070' }],
  estimated_consumption_w: 410,
  consumption_complete: true,
  consumption_partial: false,
  missing_consumption: [],
} as unknown as components['schemas']['ConfigurationSummary']

const INFORME = {
  status: 'compatible_con_advertencias',
  results: [],
} as unknown as CompatibilityReport

test('bajo la tabla muestra TOTAL mono, parcial sin nombres, consumo y estado visible', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenArmador, {
      resumen: RESUMEN,
      piezasCount: 3,
      informe: INFORME,
    }),
  )

  expect(html).toContain('Total')
  expect(html).toContain('uppercase')
  expect(html).toContain('$1,240.50')
  expect(html).toContain('Parcial: 2 de 3 con precio')
  expect(html).not.toContain('GeForce RTX 5070')
  expect(html).toContain('Consumo')
  expect(html).toContain('410 W')
  expect(html).toContain('Compatible con advertencias')
  expect(html).toContain('font-mono')
})

test('el estado global lleva ícono y etiqueta, no solo color', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenArmador, {
      resumen: RESUMEN,
      piezasCount: 3,
      informe: INFORME,
    }),
  )

  expect(html).toContain('aria-hidden="true"')
  expect(html).toContain('Compatible con advertencias')
  expect(html).not.toMatch(/text-warning">\s*<\/span>/)
})

test('sin informe distingue validando de error de consulta', () => {
  const cargando = renderToStaticMarkup(
    createElement(ResumenArmador, {
      resumen: null,
      piezasCount: 2,
      informe: null,
      estadoCompat: 'cargando',
    }),
  )
  const error = renderToStaticMarkup(
    createElement(ResumenArmador, {
      resumen: null,
      piezasCount: 2,
      informe: null,
      estadoCompat: 'error',
    }),
  )

  expect(cargando).toContain('Validando…')
  expect(cargando).toContain('role="status"')
  expect(error).toContain('No disponible')
  expect(error).toContain('role="alert"')
})

test('sin piezas no afirma compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenArmador, {
      resumen: null,
      piezasCount: 0,
      informe: null,
    }),
  )

  expect(html).toContain('0 de 0 con precio')
  expect(html).not.toContain('Compatible')
})
