import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { ReporteConfiguracion } from './config-report'

type ConfigurationReport = components['schemas']['ConfigurationReport']
type Configuration = components['schemas']['Configuration']
type GameEstimate = components['schemas']['GameEstimate']

const NOTA = 'Los valores son aproximados y provienen de datasets públicos.'
const PUBLIC_ID = '0e7aad7b-0d9b-4e0b-9d2d-9c3c7b9a1f11'

function configuracion(parcial: Partial<Configuration> = {}): Configuration {
  return {
    public_id: PUBLIC_ID,
    components: [
      {
        category: 'cpu',
        modules: null,
        quantity: 1,
        component: {
          brand: 'Marca',
          category: 'cpu',
          id: 10,
          model_key: null,
          name: 'Procesador sintético',
          reference_price: 300,
          key_specs: [],
        },
      },
      {
        category: 'gpu',
        modules: null,
        quantity: 1,
        component: {
          brand: 'Marca',
          category: 'gpu',
          id: 20,
          model_key: null,
          name: 'Gráfica sintética',
          reference_price: 745.6,
          key_specs: [],
        },
      },
    ],
    summary: {
      consumption_complete: true,
      consumption_partial: false,
      estimated_consumption_w: 420,
      missing_consumption: [],
      missing_prices: [],
      price_complete: true,
      total_price: 1045.6,
    },
    ...parcial,
  }
}

function juego(parcial: Partial<GameEstimate> = {}): GameEstimate {
  return {
    game: 'Juego sintético',
    status: 'ok',
    origin: 'direct',
    bottleneck: 'gpu',
    bottleneck_note: 'La GPU marca el ritmo.',
    message: 'Dato directo del dataset.',
    label: 'Estimado',
    fps: { min: 61, point: 72, max: 85 },
    confidence: 'alta',
    classification: 'fluido',
    ...parcial,
  }
}

function reporte(parcial: Partial<ConfigurationReport> = {}): ConfigurationReport {
  return {
    configuration: configuracion(),
    compatibility: {
      status: 'compatible',
      measurements: {},
      results: [],
      consumption: {
        base_w: 525,
        estimated: true,
        minimum_w: 650,
        missing: [],
        notes: [],
        parts: [],
        safety_margin_percent: 20,
        status: 'completo',
        suggested_margin_percent: 50,
        suggested_w: 800,
        uncertainty_margin_percent: 10,
      },
    },
    fps: {
      missing: [],
      notes: [NOTA],
      quality: 'high',
      resolution: '1920x1080',
      results: [juego()],
    },
    sources: ['dataset'],
    notes: [
      'Los FPS del reporte son estimados: se publican como rango y confianza, no como una medición exacta.',
      'Las fuentes se citan como «dataset».',
    ],
    ...parcial,
  }
}

test('el reporte reúne piezas, costo, consumo, compatibilidad y FPS de la API', () => {
  const html = renderToStaticMarkup(createElement(ReporteConfiguracion, { informe: reporte() }))

  expect(html).toContain('Reporte de configuración')
  expect(html).toContain(PUBLIC_ID)
  expect(html).toContain('Procesador sintético')
  expect(html).toContain('Gráfica sintética')
  expect(html).toContain('$1,045.60')
  expect(html).toContain('525 W')
  expect(html).toContain('650 W')
  expect(html).toContain('Compatible')
  expect(html).toContain('61–85 FPS')
  expect(html).toContain('>Estimado<')
  expect(html).toContain('Confianza alta')
  expect(html).toContain('La GPU marca el ritmo.')
  expect(html).toContain('Fuentes')
  expect(html).toContain('dataset')
  expect(html).toContain(NOTA)
})

test('el reporte siempre incluye la nota de estimación aunque la API no la repita', () => {
  const html = renderToStaticMarkup(
    createElement(ReporteConfiguracion, {
      informe: reporte({ notes: [], fps: { ...reporte().fps, notes: [] } }),
    }),
  )

  expect(html).toContain(NOTA)
  expect(html).toContain('estimados')
})

test('sin datos suficientes no inventa FPS ni valores', () => {
  const sinDatos = reporte({
    fps: {
      ...reporte().fps,
      results: [
        juego({
          status: 'insufficient',
          fps: null,
          label: null,
          confidence: null,
          classification: null,
          bottleneck: null,
          message: 'La GPU no tiene datos para este juego.',
        }),
      ],
    },
  })
  const html = renderToStaticMarkup(createElement(ReporteConfiguracion, { informe: sinDatos }))

  expect(html).toContain('Sin datos suficientes')
  expect(html).toContain('La GPU no tiene datos para este juego.')
  expect(html).not.toContain('61–85 FPS')
})

test('un precio faltante se informa como parcial y nunca como cero', () => {
  const incompleta = reporte({
    configuration: configuracion({
      components: configuracion().components.map((pieza) =>
        pieza.category === 'gpu' && pieza.component !== undefined
          ? {
              ...pieza,
              component: { ...pieza.component, reference_price: null },
            }
          : pieza,
      ),
      summary: {
        ...configuracion().summary,
        price_complete: false,
        total_price: 300,
        missing_prices: [
          { category: 'gpu', component_id: 20, name: 'Gráfica sintética' },
        ],
      },
    }),
  })
  const html = renderToStaticMarkup(createElement(ReporteConfiguracion, { informe: incompleta }))

  expect(html).toContain('Precio parcial')
  expect(html).toContain('Sin precio')
  expect(html).not.toContain('$0.00')
})
