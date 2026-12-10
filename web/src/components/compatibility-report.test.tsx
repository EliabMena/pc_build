import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { InformeCompatibilidad } from './compatibility-report'

type CompatibilityReport = components['schemas']['CompatibilityReport']
type Severity = components['schemas']['Severity']

function resultado(
  rule: number,
  severity: Severity,
  name: string,
  message: string,
  missing_data: string[] = [],
): components['schemas']['CompatibilityResult'] {
  return {
    code: `regla_${rule}`,
    rule,
    severity,
    components: [{ component_id: rule, category: 'cpu', name }],
    message,
    missing_data,
  }
}

function informe(
  status: CompatibilityReport['status'],
  results: components['schemas']['CompatibilityResult'][],
): CompatibilityReport {
  return {
    status,
    results,
    measurements: {},
    consumption: {
      estimated: false,
      missing: [],
      notes: [],
      parts: [],
      safety_margin_percent: 20,
      status: 'incompleto',
      suggested_margin_percent: 50,
      uncertainty_margin_percent: 10,
    },
  }
}

test('sin piezas invita a empezar sin afirmar compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, { informe: null, piezasCount: 0 }),
  )

  expect(html).toContain('Agrega piezas para validar la compatibilidad.')
  expect(html).not.toContain('>Compatible<')
})

test('mientras valida lo dice como estado, no como resultado', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: null,
      piezasCount: 2,
      estado: 'cargando',
    }),
  )

  expect(html).toContain('Validando compatibilidad…')
  expect(html).toContain('role="status"')
  expect(html).not.toContain('>Incompatible<')
})

test('si la validación falla lo informa sin detalle técnico', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: null,
      piezasCount: 2,
      estado: 'error',
    }),
  )

  expect(html).toContain('No disponible')
  expect(html).toContain('role="alert"')
})

test('si la validación falla ofrece reintento cuando se conecta', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: null,
      piezasCount: 2,
      estado: 'error',
      alReintentar: () => undefined,
    }),
  )

  expect(html).toContain('Reintentar')
  expect(html).toContain('role="alert"')
})

test('muestra estado global, mensaje y pieza afectada de la API', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: informe('incompatible', [
        resultado(1, 'error', 'Ryzen sintético', 'El socket del CPU no coincide con la placa.'),
      ]),
      piezasCount: 2,
    }),
  )

  expect(html).toContain('Incompatible')
  expect(html).toContain('bg-error-container')
  expect(html).toContain('text-on-error-container')
  expect(html).toContain('<svg aria-hidden="true" class="size-4"')
  expect(html).toContain('El socket del CPU no coincide con la placa.')
  expect(html).toContain('Ryzen sintético')
  expect(html).toContain('Error')
})

test('no verificable se muestra distinto de compatible e indica qué falta', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: informe('incompleta', [
        resultado(5, 'no_verificable', 'GPU sintética', 'No se puede medir la holgura.', [
          'longitud máxima de la GPU',
        ]),
      ]),
      piezasCount: 3,
    }),
  )

  expect(html).toContain('No verificable')
  expect(html).toContain('falta longitud máxima de la GPU')
  expect(html).not.toContain('>Compatible<')
})

test('una configuración compatible muestra su estado y las reglas cumplidas', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: informe('compatible', [
        resultado(1, 'informacion', 'Ryzen sintético', 'El socket coincide.'),
      ]),
      piezasCount: 4,
    }),
  )

  expect(html).toContain('>Compatible<')
  expect(html).toContain('El socket coincide.')
  expect(html).not.toContain('No verificable')
})

test('la severidad informativa usa token e icono de información, no éxito', () => {
  const html = renderToStaticMarkup(
    createElement(InformeCompatibilidad, {
      informe: informe('compatible', [
        resultado(1, 'informacion', 'Ryzen sintético', 'El socket coincide.'),
      ]),
      piezasCount: 1,
    }),
  )

  expect(html).toContain('text-info')
  expect(html).toContain('M12 11v5.5M12 7.5h.01')
  expect(html).not.toContain('text-success')
})
