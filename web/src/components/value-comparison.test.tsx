import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { SugerenciasValor, PanelRevalidacion, TablaComparativa } from './value-comparison'

type ValueComparisonReport = components['schemas']['ValueComparisonReport']
type ValueReport = components['schemas']['ValueReport']
type GameValue = components['schemas']['GameValue']
type Suggestion = components['schemas']['Suggestion']

const NOTA = 'Los valores son aproximados y provienen de datasets públicos.'

function juego(parcial: Partial<GameValue> = {}): GameValue {
  return {
    game: 'Juego sintético',
    status: 'ok',
    fps: { min: 61.4, point: 72.6, max: 84.6 },
    confidence: 'alta',
    label: 'Estimado',
    price_per_fps: 14.4,
    message: 'Dato directo del dataset.',
    ...parcial,
  }
}

function reporte(parcial: Partial<ValueReport> = {}): ValueReport {
  return {
    compatibility: 'compatible',
    games: [juego()],
    missing_performance: [],
    missing_prices: [],
    performance: [
      {
        category: 'cpu',
        component_id: 10,
        name: 'Procesador sintético',
        points: 1000,
        reference_price: 300,
        price_per_point: 0.3,
      },
      {
        category: 'gpu',
        component_id: 20,
        name: 'Gráfica sintética',
        points: 2000,
        reference_price: 600,
        price_per_point: 0.3,
      },
    ],
    performance_points: 3000,
    price_per_point: 0.3,
    price_status: 'completo',
    suggestions: [],
    total_price: 1045.6,
    ...parcial,
  }
}

function informe(configuraciones: ValueReport[]): ValueComparisonReport {
  return {
    configurations: configuraciones,
    notes: [
      'Los precios son de referencia y provienen del dataset.',
      'El precio por FPS usa el FPS central estimado de cada juego.',
    ],
    quality: 'high',
    resolution: '1920x1080',
  }
}

function sugerencia(parcial: Partial<Suggestion> = {}): Suggestion {
  return {
    category: 'cpu',
    current: {
      category: 'cpu',
      component_id: 10,
      name: 'Procesador sintético',
      reference_price: 300,
      points: 1000,
      price_per_point: 0.3,
    },
    alternative: {
      category: 'cpu',
      component_id: 11,
      name: 'Procesador alternativo',
      reference_price: 250,
      points: 950,
      price_per_point: 0.2632,
    },
    improvement_percent: 12.2,
    compatibility: 'compatible_con_advertencias',
    message:
      'Cambiar Procesador sintético por Procesador alternativo mejora la relación precio/rendimiento un 12.2 % y conserva la compatibilidad validada, con advertencias.',
    ...parcial,
  }
}

test('la tabla compara precio total, precio por FPS, rango y confianza de la API', () => {
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), reporte({ label: 'Alternativa' })]),
      etiquetas: ['Base', 'Económica'],
    }),
  )

  expect(html).toContain('Base')
  expect(html).toContain('Económica')
  expect(html).toContain('Precio total')
  expect(html).toContain('$1,045.60')
  expect(html).toContain('Precio por FPS · Juego sintético')
  expect(html).toContain('$14.40 / FPS')
  expect(html).toContain('61–85 FPS')
  expect(html).toContain('Estimado')
  expect(html).toContain('Confianza alta')
  expect(html).toContain('Precio por punto')
  expect(html).toContain('$0.30 / punto')
  expect(html).toContain(NOTA)
})

test('marca las filas que difieren sin declarar una mejor configuración', () => {
  const barata = reporte({
    games: [juego({ price_per_fps: 9.5 })],
    price_per_point: 0.22,
    total_price: 800,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), barata]),
      etiquetas: ['Base', 'Económica'],
    }),
  )

  expect(html).toContain('Difiere')
  expect(html).not.toContain('>Mejor<')
})

test('la API no publica veredicto: no marca «Mejor» aunque los valores difieran', () => {
  const barata = reporte({
    games: [juego({ price_per_fps: 9.5 })],
    price_per_point: 0.22,
    total_price: 800,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), barata]),
      etiquetas: ['Base', 'Económica'],
    }),
  )

  expect(html).not.toContain('Mejor')
  expect(html).not.toContain('No se marca')
})

test('si falta el puntaje muestra el nombre y el motivo de la API', () => {
  const sinPuntaje = reporte({
    performance: [
      {
        category: 'gpu',
        component_id: 20,
        name: 'Gráfica sintética',
        points: 2000,
        reference_price: 600,
        price_per_point: 0.3,
      },
    ],
    missing_performance: [
      {
        category: 'cpu',
        component_id: 10,
        name: 'Procesador sin puntaje',
        reason: 'La pieza no tiene puntaje de rendimiento en el modelo de FPS.',
      },
    ],
    price_per_point: null,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([sinPuntaje]),
      etiquetas: ['Base'],
    }),
  )

  expect(html).toContain('Procesador sin puntaje')
  expect(html).toContain('La pieza no tiene puntaje de rendimiento en el modelo de FPS.')
})

test('tampoco marca «Mejor» cuando las bases de puntaje difieren', () => {
  const soloCpu = reporte({
    performance: [
      {
        category: 'cpu',
        component_id: 10,
        name: 'Procesador sintético',
        points: 1000,
        reference_price: 300,
        price_per_point: 0.3,
      },
    ],
    price_per_point: 0.5,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), soloCpu]),
      etiquetas: ['Base', 'Solo CPU'],
    }),
  )

  expect(html).not.toContain('Mejor')
  expect(html).not.toContain('No se marca')
})

test('las diferencias usan regla de 2 px además de la etiqueta', () => {
  const barata = reporte({
    games: [juego({ price_per_fps: 9.5 })],
    price_per_point: 0.22,
    total_price: 800,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), barata]),
      etiquetas: ['Base', 'Económica'],
    }),
  )

  expect(html).toContain('Difiere')
  expect(html).toContain('border-l-2')
  expect(html).toContain('border-outline')
  expect(html).not.toContain('bg-secondary-container/30')
})

test('con precios parciales tampoco declara una mejor configuración', () => {
  const barata = reporte({
    games: [juego({ price_per_fps: 9.5 })],
    price_status: 'parcial',
    total_price: 800,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), barata]),
      etiquetas: ['Base', 'Económica'],
    }),
  )

  expect(html).not.toContain('Mejor')
})

test('mientras actualiza mantiene las diferencias y no declara un ganador', () => {
  const barata = reporte({
    games: [juego({ price_per_fps: 9.5 })],
    price_per_point: 0.22,
    total_price: 800,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte(), barata]),
      etiquetas: ['Base', 'Económica'],
      vigente: false,
    }),
  )

  expect(html).not.toContain('Mejor')
  expect(html).toContain('Difiere')
  expect(html).toContain('aria-busy="true"')
})

test('sin datos suficientes no inventa FPS ni precio por FPS', () => {  const sinDatos = reporte({
    games: [
      juego({
        status: 'insufficient',
        fps: null,
        confidence: null,
        label: null,
        price_per_fps: null,
        message: 'La GPU no tiene datos para este juego.',
      }),
    ],
    price_per_point: null,
    total_price: null,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([sinDatos]),
      etiquetas: ['Base'],
    }),
  )

  expect(html).toContain('Sin datos suficientes')
  expect(html).toContain('Sin dato')
  expect(html).not.toContain('61–85 FPS')
  expect(html).not.toContain('$0.00 / FPS')
})

test('muestra estado de compatibilidad, precios faltantes y notas del informe', () => {
  const incompleta = reporte({
    compatibility: 'incompatible',
    missing_prices: [
      {
        category: 'gpu',
        component_id: 20,
        name: 'Gráfica sin precio',
        reason: 'La fuente no trae precio de referencia.',
      },
    ],
    price_status: 'parcial',
    total_price: 300,
  })
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([incompleta]),
      etiquetas: ['Base'],
    }),
  )

  expect(html).toContain('Incompatible')
  expect(html).toContain('bg-error-container')
  expect(html).toContain('text-on-error-container')
  expect(html).toContain('Precios parciales')
  expect(html).toContain('Gráfica sin precio')
  expect(html).toContain('Los precios son de referencia y provienen del dataset.')
})

test('las sugerencias explican la mejora y se pueden aplicar con un clic', () => {
  const html = renderToStaticMarkup(
    createElement(SugerenciasValor, {
      informe: informe([reporte({ suggestions: [sugerencia()] })]),
      etiquetas: ['Base'],
      alAplicar: () => undefined,
    }),
  )

  expect(html).toContain('Sugerencias aplicables con un clic')
  expect(html).toContain('Procesador alternativo')
  expect(html).toContain('12.2 %')
  expect(html).toContain('Compatible con advertencias')
  expect(html).toContain('Aplicar sugerencia')
  expect(html).toContain('Se revalida la compatibilidad al aplicar')
})

test('sin sugerencias lo dice sin inventar alternativas', () => {
  const html = renderToStaticMarkup(
    createElement(SugerenciasValor, {
      informe: informe([reporte({ suggestions: [] })]),
      etiquetas: ['Base'],
      alAplicar: () => undefined,
    }),
  )

  expect(html).toContain('No hay sugerencias compatibles')
  expect(html).not.toContain('Aplicar sugerencia</button>')
})

test('el panel no dice revalidada mientras la API no confirma', () => {
  const html = renderToStaticMarkup(
    createElement(PanelRevalidacion, {
      mensaje: 'Sugerencia aplicada de prueba.',
      veredicto: { tipo: 'pendiente' },
      puedeDeshacer: true,
      alDeshacer: () => undefined,
    }),
  )

  expect(html).toContain('Revalidando la compatibilidad con la API…')
  expect(html).not.toContain('Compatibilidad revalidada')
  expect(html).toContain('Deshacer cambio')
})

test('el panel informa el fallo sin afirmar compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(PanelRevalidacion, {
      mensaje: 'Sugerencia aplicada de prueba.',
      veredicto: { tipo: 'error' },
      puedeDeshacer: true,
      alDeshacer: () => undefined,
      alReintentar: () => undefined,
    }),
  )

  expect(html).toContain('No se pudo revalidar la compatibilidad')
  expect(html).toContain('role="alert"')
  expect(html).toContain('Reintentar')
  expect(html).not.toContain('Compatibilidad revalidada')
})

test('sin confianza lo dice explícitamente y no la inventa', () => {
  const html = renderToStaticMarkup(
    createElement(TablaComparativa, {
      informe: informe([reporte({ games: [juego({ confidence: null })] })]),
      etiquetas: ['Base'],
    }),
  )

  expect(html).toContain('Confianza no informada')
  expect(html).not.toContain('Confianza alta')
})

test('el panel confirma la compatibilidad solo con la respuesta vigente', () => {
  const html = renderToStaticMarkup(
    createElement(PanelRevalidacion, {
      mensaje: 'Sugerencia aplicada de prueba.',
      veredicto: { tipo: 'confirmada', compatibilidad: 'compatible' },
      puedeDeshacer: true,
      alDeshacer: () => undefined,
    }),
  )

  expect(html).toContain('Compatibilidad revalidada: Compatible')
  expect(html).toContain('La configuración sigue siendo compatible.')
  expect(html).toContain('role="status"')
})
