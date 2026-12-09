/**
 * Explicación del validador en el visor (spec 4.5).
 *
 * La capa visual solo muestra el mensaje de la API. Sin resultados no afirma
 * compatibilidad y sin informe lo dice de forma explícita.
 */
import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { CompatibilityReport } from '../lib/compatibilidad'
import type { PiezaEnVisor } from './configuracion'
import { AvisoExcesoGpu, DetalleCompatibilidad } from './visor'

const PIEZA: PiezaEnVisor = {
  clave: 'gpu_nvidia',
  categoria: 'gpu',
  anclaje: { tipo: 'gpu' },
  componenteId: 7,
  nombre: 'GeForce RTX 4090',
}

const INFORME: CompatibilityReport = {
  status: 'incompatible',
  results: [
    {
      rule: 5,
      code: 'gpu_length',
      severity: 'error',
      components: [
        { category: 'gpu', component_id: 7, name: 'GeForce RTX 4090' },
      ],
      message: 'La GPU no cabe en el gabinete.',
      missing_data: [],
    },
  ],
  measurements: { gpu_clearance_mm: -25, psu_margin_w: null },
  consumption: {
    status: 'completo',
    base_w: 0,
    uncertainty_margin_percent: 0,
    safety_margin_percent: 20,
    suggested_margin_percent: 50,
    minimum_w: null,
    suggested_w: null,
    estimated: false,
    parts: [],
    missing: [],
    notes: [],
  },
}

test('al tocar una pieza muestra la explicación del validador', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, { pieza: PIEZA, informe: INFORME }),
  )

  expect(html).toContain('GeForce RTX 4090')
  expect(html).toContain('Error')
  expect(html).toContain('La GPU no cabe en el gabinete.')
  expect(html).toContain('La GPU sobresale 25 mm del gabinete.')
})

test('sin resultados no afirma compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, {
      pieza: PIEZA,
      informe: { ...INFORME, results: [], measurements: {} },
    }),
  )

  expect(html).toContain('no reporta observaciones')
  expect(html).not.toContain('Compatible')
})

test('sin informe avisa que el visor no calcula compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, { pieza: PIEZA, informe: null }),
  )

  expect(html).toContain('no calcula compatibilidad')
  expect(html).not.toContain('El validador no reporta observaciones')
})

test('el aviso de exceso solo aparece con una medida positiva', () => {
  expect(
    renderToStaticMarkup(createElement(AvisoExcesoGpu, { excesoMm: 25 })),
  ).toContain('25 mm')
  expect(
    renderToStaticMarkup(createElement(AvisoExcesoGpu, { excesoMm: null })),
  ).toBe('')
})

test('una advertencia se muestra como tal sin tratarla como error', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, {
      pieza: PIEZA,
      informe: {
        ...INFORME,
        status: 'compatible_con_advertencias',
        results: [
          {
            ...INFORME.results[0]!,
            severity: 'advertencia',
            code: 'gpu_margin',
            message: 'El margen de la fuente es bajo.',
            components: INFORME.results[0]!.components,
          },
        ],
        measurements: {},
      },
    }),
  )

  expect(html).toContain('Advertencia')
  expect(html).toContain('El margen de la fuente es bajo.')
  expect(html).not.toContain('>Error<')
})

test('no verificable indica qué dato falta y no afirma compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, {
      pieza: PIEZA,
      informe: {
        ...INFORME,
        status: 'incompleta',
        results: [
          {
            ...INFORME.results[0]!,
            severity: 'no_verificable',
            message: 'No se puede medir la holgura.',
            missing_data: ['longitud máxima de la GPU'],
          },
        ],
        measurements: {},
      },
    }),
  )

  expect(html).toContain('No verificable')
  expect(html).toContain('falta longitud máxima de la GPU')
  expect(html).not.toContain('>Compatible<')
})

test('un informe obsoleto de otra configuración no explica la pieza actual', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, {
      pieza: PIEZA,
      informe: {
        ...INFORME,
        results: [
          {
            ...INFORME.results[0]!,
            message: 'La GPU vieja no cabe.',
            components: [{ category: 'gpu', component_id: 99, name: 'GPU vieja' }],
          },
        ],
      },
    }),
  )

  expect(html).toContain('no reporta observaciones')
  expect(html).not.toContain('La GPU vieja no cabe.')
})

test('sin pieza tocada invita a tocar una, sin prometer nada', () => {
  const html = renderToStaticMarkup(
    createElement(DetalleCompatibilidad, { informe: INFORME }),
  )
  expect(html).toContain('Toca una pieza del visor')
  expect(html).not.toContain('compatible')
})
