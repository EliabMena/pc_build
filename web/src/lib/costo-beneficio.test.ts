import { describe, expect, test } from 'bun:test'
import type { components } from '../api/schema'
import {
  aplicarSugerencia,
  construirSolicitudValor,
  etiquetaEstadoPrecio,
  evaluarRevalidacion,
  firmaComponentes,
  formatearPrecioPorFps,
  formatearPrecioPorPunto,
  hayDiferencia,
  mejoresIndices,
  mejoresPrecioPorFps,
  motivoNoComparablePunto,
  piezaRendimiento,
} from './costo-beneficio'

type Suggestion = components['schemas']['Suggestion']
type ValueConfigurationInput = components['schemas']['ValueConfigurationInput']

function sugerencia(parcial: Partial<Suggestion> = {}): Suggestion {
  return {
    category: 'cpu',
    current: {
      category: 'cpu',
      component_id: 10,
      name: 'Procesador actual',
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
    compatibility: 'compatible',
    message: 'Cambiar Procesador actual por Procesador alternativo mejora la relación.',
    ...parcial,
  }
}

const configuracion: ValueConfigurationInput = {
  label: 'Mi configuración',
  components: [
    { category: 'cpu', component_id: 10, quantity: 1 },
    { category: 'gpu', component_id: 20, quantity: 1 },
  ],
}

type GameValue = components['schemas']['GameValue']

function juegoValor(parcial: Partial<GameValue> = {}): GameValue {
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

function reporteValor(
  parcial: Partial<components['schemas']['ValueReport']> = {},
): components['schemas']['ValueReport'] {
  return {
    compatibility: 'compatible',
    games: [],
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
    total_price: 900,
    ...parcial,
  }
}

describe('solicitud de costo-beneficio', () => {
  test('conserva piezas y etiquetas y limpia los juegos vacíos', () => {
    const solicitud = construirSolicitudValor({
      configuraciones: [configuracion],
      juegos: ['  Juego sintético  ', '   '],
      resolucion: '1440p',
      calidad: 'high',
    })

    expect(solicitud).toEqual({
      configurations: [
        {
          label: 'Mi configuración',
          components: [
            { category: 'cpu', component_id: 10, quantity: 1 },
            { category: 'gpu', component_id: 20, quantity: 1 },
          ],
        },
      ],
      games: ['Juego sintético'],
      resolution: '1440p',
      quality: 'high',
    })
  })
})

describe('resaltado de diferencias', () => {
  test('marca el índice del menor valor finito', () => {
    expect(mejoresIndices([12.5, 8.2, null])).toEqual([1])
  })

  test('marca todos los empates del menor valor', () => {
    expect(mejoresIndices([8, 8, 12.1])).toEqual([0, 1])
  })

  test('no marca mejor si todos los valores son iguales', () => {
    expect(mejoresIndices([8, 8])).toEqual([])
  })

  test('no marca un mejor con un solo valor ni con valores ausentes', () => {
    expect(mejoresIndices([5])).toEqual([])
    expect(mejoresIndices([null, null])).toEqual([])
  })

  test('detecta filas con valores distintos', () => {
    expect(hayDiferencia(['$1,200.00', '$1,450.00'])).toBe(true)
    expect(hayDiferencia(['Sin dato', 'Sin dato'])).toBe(false)
  })
})

describe('mejor precio por FPS comparable', () => {
  const conPrecio = (precio: number, parcial: Partial<components['schemas']['ValueReport']> = {}) =>
    reporteValor({
      games: [juegoValor({ price_per_fps: precio })],
      ...parcial,
    })

  test('marca el menor solo con precios completos y valores presentes', () => {
    expect(mejoresPrecioPorFps([conPrecio(14.4), conPrecio(9.5)], 0)).toEqual([1])
  })

  test('con precios parciales no elige ganador', () => {
    expect(
      mejoresPrecioPorFps([conPrecio(14.4), conPrecio(9.5, { price_status: 'parcial' })], 0),
    ).toEqual([])
  })

  test('si falta un precio por FPS no inventa una comparación', () => {
    expect(
      mejoresPrecioPorFps(
        [conPrecio(14.4), conPrecio(9.5, { games: [juegoValor({ price_per_fps: null })] })],
        0,
      ),
    ).toEqual([])
  })

  test('con una sola configuración no hay comparación', () => {
    expect(mejoresPrecioPorFps([conPrecio(14.4)], 0)).toEqual([])
  })
})

describe('formato de precio por rendimiento', () => {
  test('el precio por FPS lleva su unidad y dos decimales', () => {
    expect(formatearPrecioPorFps(14.4)).toBe('$14.40 / FPS')
  })

  test('el precio por punto lleva su unidad', () => {
    expect(formatearPrecioPorPunto(0.2632)).toBe('$0.26 / punto')
  })

  test('un valor ausente se dice, no se asume cero', () => {
    expect(formatearPrecioPorFps(null)).toBe('Sin dato')
    expect(formatearPrecioPorPunto(undefined)).toBe('Sin dato')
    expect(formatearPrecioPorFps(Number.NaN)).toBe('Sin dato')
  })
})

describe('estado de precios publicado por la API', () => {
  test('traduce los tres estados', () => {
    expect(etiquetaEstadoPrecio('completo')).toBe('Precios completos')
    expect(etiquetaEstadoPrecio('parcial')).toBe('Precios parciales')
    expect(etiquetaEstadoPrecio('sin_precios')).toBe('Sin precios')
  })
})

describe('aplicar una sugerencia', () => {
  test('sustituye solo la pieza indicada y conserva el resto de la configuración', () => {
    const resultado = aplicarSugerencia(configuracion.components ?? [], sugerencia())

    expect(resultado).toEqual([
      { category: 'cpu', component_id: 11, quantity: 1 },
      { category: 'gpu', component_id: 20, quantity: 1 },
    ])
  })

  test('conserva la cantidad de la pieza reemplazada', () => {
    const componentes = [{ category: 'cpu' as const, component_id: 10, quantity: 2 }]

    const resultado = aplicarSugerencia(componentes, sugerencia())

    expect(resultado).toEqual([{ category: 'cpu', component_id: 11, quantity: 2 }])
  })

  test('si la pieza no estaba en la lista, se agrega con cantidad uno', () => {
    const resultado = aplicarSugerencia([], sugerencia())

    expect(resultado).toEqual([{ category: 'cpu', component_id: 11, quantity: 1 }])
  })
})

describe('firma de las piezas comparadas', () => {
  test('distingue configuraciones y piezas en orden', () => {
    expect(
      firmaComponentes([
        configuracion,
        {
          label: 'Otra',
          components: [{ category: 'cpu', component_id: 11, quantity: 1 }],
        },
      ]),
    ).toBe('cpu:10:1,gpu:20:1||cpu:11:1')
  })
})

describe('revalidación de la compatibilidad', () => {
  const base = {
    firmaAplicada: 'cpu:10:1',
    firmaActual: 'cpu:10:1',
    cargando: false,
    error: false,
    exitoso: true,
    placeholder: false,
    compatibilidad: 'compatible' as const,
  }

  test('no confirma con datos placeholder de la petición anterior', () => {
    expect(evaluarRevalidacion({ ...base, placeholder: true })).toEqual({ tipo: 'pendiente' })
  })

  test('confirma solo cuando la respuesta vigente coincide con la solicitud aplicada', () => {
    expect(evaluarRevalidacion(base)).toEqual({
      tipo: 'confirmada',
      compatibilidad: 'compatible',
    })
  })

  test('una firma distinta sigue pendiente', () => {
    expect(evaluarRevalidacion({ ...base, firmaActual: 'gpu:20:1' })).toEqual({
      tipo: 'pendiente',
    })
  })

  test('mientras carga no confirma aunque haya datos previos', () => {
    expect(evaluarRevalidacion({ ...base, cargando: true })).toEqual({ tipo: 'pendiente' })
  })

  test('un error de la API se informa como error, no como revalidada', () => {
    expect(evaluarRevalidacion({ ...base, error: true })).toEqual({ tipo: 'error' })
  })

  test('sin compatibilidad vigente no confirma', () => {
    expect(evaluarRevalidacion({ ...base, compatibilidad: undefined })).toEqual({
      tipo: 'pendiente',
    })
  })
})

describe('piezas de rendimiento en la tabla', () => {
  test('usa el nombre de la pieza con puntaje', () => {
    expect(piezaRendimiento(reporteValor(), 'cpu')).toEqual({
      nombre: 'Procesador sintético',
      motivo: null,
    })
  })

  test('si falta el puntaje usa el nombre y el motivo que publica la API', () => {
    const reporte = reporteValor({
      performance: [reporteValor().performance[1]!],
      missing_performance: [
        {
          category: 'cpu',
          component_id: 10,
          name: 'Procesador sin puntaje',
          reason: 'La pieza no tiene puntaje de rendimiento en el modelo de FPS.',
        },
      ],
    })

    expect(piezaRendimiento(reporte, 'cpu')).toEqual({
      nombre: 'Procesador sin puntaje',
      motivo: 'La pieza no tiene puntaje de rendimiento en el modelo de FPS.',
    })
  })

  test('sin pieza ni motivo de la API no inventa un nombre', () => {
    const reporte = reporteValor({ performance: [], missing_performance: [] })

    expect(piezaRendimiento(reporte, 'gpu')).toEqual({
      nombre: 'Sin datos suficientes',
      motivo: null,
    })
  })
})

describe('comparabilidad del precio por punto', () => {
  test('dos configuraciones con la misma base de puntaje son comparables', () => {
    expect(motivoNoComparablePunto([reporteValor(), reporteValor()])).toBeNull()
  })

  test('bases de puntaje distintas no se presentan como comparables', () => {
    const soloCpu = reporteValor({
      performance: [reporteValor().performance[0]!],
      price_per_point: 0.5,
    })

    expect(motivoNoComparablePunto([reporteValor(), soloCpu])).toContain(
      'no cubren las mismas piezas',
    )
  })

  test('si falta la relación en alguna configuración lo explica', () => {
    expect(
      motivoNoComparablePunto([reporteValor(), reporteValor({ price_per_point: null })]),
    ).toContain('falta')
  })

  test('con una sola configuración no hay comparación que explicar', () => {
    expect(motivoNoComparablePunto([reporteValor()])).toBeNull()
  })
})
