import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  compararValor,
  consultarCatalogo,
  consultarCompatibilidadGuardada,
  consultarComponente,
  consultarConfiguracion,
  consultarDashboard,
  consultarJuegosFps,
  consultarSalud,
  previsualizarConfiguracion,
  simularFps,
  solicitarReporteConfiguracion,
  verificarCompatibilidad,
} from './requests'

const API_URL_ORIGINAL = process.env['API_URL']
test('consulta GET /fps/games y conserva los nombres originales del catálogo', async () => {
  process.env['API_URL'] = base
  expect(await consultarJuegosFps()).toEqual({ ok: true, data: { games: ['Juego: Edición, II', 'Otro JUEGO'] } })
  expect(ultimoMetodo).toBe('GET')
  expect(new URL(ultimaConsulta).pathname).toBe('/fps/games')
})
let servidor: ReturnType<typeof Bun.serve>
let base = ''
let saludDegradada = false
let ultimaConsulta = ''
let ultimoMetodo = ''
let ultimoCuerpo: unknown

const pagina = {
  items: [
    {
      id: 7,
      brand: 'Marca',
      category: 'cpu',
      name: 'Procesador sintético',
      reference_price: 199.5,
    },
  ],
  page: 1,
  page_size: 12,
  total: 1,
}

const configuracion = {
  public_id: 'abc123',
  components: [],
  summary: {
    consumption_complete: false,
    consumption_partial: true,
    estimated_consumption_w: null,
    missing_consumption: [],
    missing_prices: [],
    price_complete: false,
    total_price: null,
  },
}

const vistaPrevia = {
  components: [],
  summary: configuracion.summary,
}

const informeCompatibilidad = {
  status: 'compatible',
  results: [],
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

const dashboard = {
  budget_ranges: [],
  compatibility_errors: [],
  data_coverage: { direct: 0, estimated: 0, extrapolated: 0, insufficient: 0, total: 0 },
  most_queried_games: [],
  most_selected_components: [],
  notes: ['Datos sintéticos'],
}

const informeFps = {
  resolution: '1920x1080',
  quality: 'high',
  missing: [],
  results: [
    {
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
    },
  ],
  notes: ['Los valores son aproximados y provienen de datasets públicos.'],
}

const informeValor = {
  resolution: '1920x1080',
  quality: 'high',
  configurations: [
    {
      label: 'Base',
      compatibility: 'compatible',
      total_price: 1200,
      price_status: 'completo',
      missing_prices: [],
      performance_points: null,
      performance: [],
      missing_performance: [],
      price_per_point: null,
      games: [
        {
          game: 'Juego sintético',
          status: 'ok',
          fps: { min: 60, point: 72, max: 85 },
          confidence: 'alta',
          label: 'Estimado',
          price_per_fps: 12.5,
          message: 'Dato directo del dataset.',
        },
      ],
      suggestions: [],
    },
  ],
  notes: ['Los precios son de referencia y provienen del dataset.'],
}

const informeReporte = {
  configuration: configuracion,
  compatibility: informeCompatibilidad,
  fps: informeFps,
  sources: ['dataset'],
  notes: [
    'Los FPS del reporte son estimados: se publican como rango y confianza, no como una medición exacta.',
    'Las fuentes se citan como «dataset».',
  ],
}

const detalle = {
  id: 7,
  category: 'cpu',
  name: 'Procesador sintético',
  reference_price: 199.5,
  model_key: null,
  specs: { socket: 'AM5', tdp_w: 105, integrated_graphics: null },
  power_connectors: [],
  missing_fields: ['model_key'],
}

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json' },
  })
}

beforeAll(() => {
  servidor = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(peticion) {
      const url = new URL(peticion.url)
      ultimaConsulta = url.href
      ultimoMetodo = peticion.method
      if (peticion.method === 'POST') ultimoCuerpo = await peticion.json()
      if (url.pathname === '/configurations/preview') return json(vistaPrevia)
      if (url.pathname === '/reports/configurations') return json(informeReporte)
      if (url.pathname === '/value/comparisons') return json(informeValor)
      if (url.pathname === '/fps/games') return json({ games: ['Juego: Edición, II', 'Otro JUEGO'] })
      if (url.pathname === '/fps/simulations') return json(informeFps)
      if (url.pathname === '/compatibility') return json(informeCompatibilidad)
      if (url.pathname === '/configurations/abc123/compatibility') {
        return json(informeCompatibilidad)
      }
      if (url.pathname === '/health') {
        return saludDegradada
          ? json({ status: 'degraded', database: 'error' }, 503)
          : json({ status: 'ok', database: 'ok' })
      }
      if (url.pathname === '/components') {
        if (url.searchParams.get('q') === 'falla') {
          return json({ code: 'catalogo_no_disponible', message: 'El catálogo no está disponible' }, 500)
        }
        return json(pagina)
      }
      if (url.pathname === '/components/7') {
        return json(detalle)
      }
      if (url.pathname === '/components/99') {
        return json({ code: 'no_encontrada', message: 'La pieza no existe' }, 404)
      }
      if (url.pathname.startsWith('/configurations/')) {
        if (url.pathname.endsWith('/no-existe')) {
          return json({ code: 'no_encontrada', message: 'La configuración no existe' }, 404)
        }
        return json(configuracion)
      }
      if (url.pathname === '/dashboard') {
        return json(dashboard)
      }
      return json({ code: 'no_encontrada', message: 'La ruta no existe' }, 404)
    },
  })
  base = `http://127.0.0.1:${servidor.port}`
})

afterAll(() => {
  servidor.stop(true)
  if (API_URL_ORIGINAL === undefined) {
    delete process.env['API_URL']
  } else {
    process.env['API_URL'] = API_URL_ORIGINAL
  }
})

describe('normalización de API_URL', () => {
  test('sin API_URL las tres consultas responden con un mensaje entendible', async () => {
    delete process.env['API_URL']
    const resultados = await Promise.all([
      consultarCatalogo({ category: 'cpu' }),
      consultarConfiguracion('abc123'),
      consultarDashboard(),
    ])
    for (const resultado of resultados) {
      expect(resultado.ok).toBe(false)
      if (!resultado.ok) {
        expect(resultado.message).toContain('no tiene configurada la dirección de la API')
      }
    }
  })

  test('una API_URL inválida tampoco escapa en catálogo, configuración ni dashboard', async () => {
    process.env['API_URL'] = 'ftp://servidor'
    const resultados = await Promise.all([
      consultarCatalogo({ category: 'gpu' }),
      consultarConfiguracion('abc123'),
      consultarDashboard(),
    ])
    for (const resultado of resultados) {
      expect(resultado.ok).toBe(false)
      if (!resultado.ok) {
        expect(resultado.message).toContain('no tiene configurada la dirección de la API')
      }
    }
  })

  test('un fallo de conexión se informa sin detalle técnico', async () => {
    const temporal = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => json({}),
    })
    const puerto = temporal.port
    temporal.stop(true)
    process.env['API_URL'] = `http://127.0.0.1:${puerto}`
    const resultado = await consultarDashboard()
    expect(resultado.ok).toBe(false)
    if (!resultado.ok) {
      expect(resultado.message).toContain('No se pudo conectar con la API')
    }
  })
})

describe('respuestas normales de la API', () => {
  test('el catálogo devuelve la página tipada', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarCatalogo({ category: 'cpu', page: 1, page_size: 12 })
    expect(resultado.ok).toBe(true)
    if (resultado.ok) {
      expect(resultado.data.total).toBe(1)
      expect(resultado.data.items[0]?.name).toBe('Procesador sintético')
    }
  })

  test('la configuración compartida devuelve sus datos', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarConfiguracion('abc123')
    expect(resultado.ok).toBe(true)
    if (resultado.ok) {
      expect(resultado.data.public_id).toBe('abc123')
    }
  })

  test('preview envía las líneas a la API y devuelve su summary sin cálculo web', async () => {
    process.env['API_URL'] = base
    const componentes = [{ category: 'cpu', component_id: 7, quantity: 1 }]
    const resultado = await previsualizarConfiguracion(componentes)

    expect(resultado.ok).toBe(true)
    expect(new URL(ultimaConsulta).pathname).toBe('/configurations/preview')
    expect(ultimoMetodo).toBe('POST')
    expect(ultimoCuerpo).toEqual({ components: componentes })
    if (resultado.ok) expect(resultado.data.summary).toEqual(configuracion.summary)
  })

  test('preview conserva quantity en kits de RAM según el contrato', async () => {
    process.env['API_URL'] = base
    const components = [{ category: 'memory', component_id: 12, quantity: 2 }]

    await previsualizarConfiguracion(components)

    expect(ultimoCuerpo).toEqual({ components })
  })

  test('la compatibilidad envía las líneas y devuelve el informe de la API', async () => {
    process.env['API_URL'] = base
    const componentes = [
      { category: 'cpu', component_id: 7, quantity: 1 },
      { category: 'motherboard', component_id: 8, quantity: 1 },
    ]
    const resultado = await verificarCompatibilidad(componentes)

    expect(resultado.ok).toBe(true)
    expect(new URL(ultimaConsulta).pathname).toBe('/compatibility')
    expect(ultimoMetodo).toBe('POST')
    expect(ultimoCuerpo).toEqual({ components: componentes })
    if (resultado.ok) expect(resultado.data.status).toBe('compatible')
  })

  test('la compatibilidad guardada consulta el enlace público', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarCompatibilidadGuardada('abc123')

    expect(resultado.ok).toBe(true)
    expect(new URL(ultimaConsulta).pathname).toBe('/configurations/abc123/compatibility')
    expect(ultimoMetodo).toBe('GET')
    if (resultado.ok) expect(resultado.data.status).toBe('compatible')
  })

  test('el simulador envía piezas, juegos, resolución y calidad y devuelve el informe', async () => {
    process.env['API_URL'] = base
    const solicitud = {
      components: [{ category: 'cpu' as const, component_id: 7, quantity: 1 }],
      games: ['Juego sintético'],
      resolution: '1440p',
      quality: 'ultra',
    }

    const resultado = await simularFps(solicitud)

    expect(resultado.ok).toBe(true)
    expect(new URL(ultimaConsulta).pathname).toBe('/fps/simulations')
    expect(ultimoMetodo).toBe('POST')
    expect(ultimoCuerpo).toEqual(solicitud)
    if (resultado.ok) {
      expect(resultado.data.results[0]?.label).toBe('Estimado')
      expect(resultado.data.results[0]?.fps).toEqual({ min: 61, point: 72, max: 85 })
    }
  })

  test('el costo-beneficio envía configuraciones, juegos, resolución y calidad', async () => {
    process.env['API_URL'] = base
    const solicitud = {
      configurations: [
        {
          label: 'Base',
          components: [{ category: 'cpu' as const, component_id: 7, quantity: 1 }],
        },
      ],
      games: ['Juego sintético'],
      resolution: '1440p',
      quality: 'high',
    }

    const resultado = await compararValor(solicitud)

    expect(resultado.ok).toBe(true)
    expect(new URL(ultimaConsulta).pathname).toBe('/value/comparisons')
    expect(ultimoMetodo).toBe('POST')
    expect(ultimoCuerpo).toEqual(solicitud)
    if (resultado.ok) {
      expect(resultado.data.configurations[0]?.games[0]?.price_per_fps).toBe(12.5)
      expect(resultado.data.configurations[0]?.compatibility).toBe('compatible')
    }
  })

  test('el reporte envía el enlace, los juegos y los ajustes a la API', async () => {
    process.env['API_URL'] = base
    const solicitud = {
      public_id: 'abc123',
      games: ['Juego sintético'],
      resolution: '1080p',
      quality: 'high',
    }

    const resultado = await solicitarReporteConfiguracion(solicitud)

    expect(resultado.ok).toBe(true)
    expect(new URL(ultimaConsulta).pathname).toBe('/reports/configurations')
    expect(ultimoMetodo).toBe('POST')
    expect(ultimoCuerpo).toEqual(solicitud)
    if (resultado.ok) {
      expect(resultado.data.sources).toEqual(['dataset'])
      expect(resultado.data.fps.results[0]?.label).toBe('Estimado')
    }
  })

  test('el dashboard devuelve el agregado', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarDashboard()
    expect(resultado.ok).toBe(true)
    if (resultado.ok) {
      expect(resultado.data.notes).toEqual(['Datos sintéticos'])
    }
  })

  test('la salud degradada se entrega como dato, no como error', async () => {
    process.env['API_URL'] = base
    saludDegradada = true
    const resultado = await consultarSalud()
    saludDegradada = false
    expect(resultado.ok).toBe(true)
    if (resultado.ok) {
      expect(resultado.data.status).toBe('degraded')
    }
  })
})

describe('errores de la API', () => {
  test('se conserva el mensaje en español de un 500', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarCatalogo({ category: 'cpu', q: 'falla' })
    expect(resultado.ok).toBe(false)
    if (!resultado.ok) {
      expect(resultado.message).toBe('El catálogo no está disponible')
    }
  })

  test('se conserva el mensaje de un 404', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarConfiguracion('no-existe')
    expect(resultado.ok).toBe(false)
    if (!resultado.ok) {
      expect(resultado.message).toBe('La configuración no existe')
    }
  })
})

describe('catálogo con filtros y detalle', () => {
  test('el listado envía búsqueda, filtros y orden a la API', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarCatalogo({
      category: 'motherboard',
      q: 'b650',
      brand: 'ASUS',
      socket: 'AM5',
      memory_type: 'DDR5',
      min_price: 100,
      max_price: 350,
      sort: 'price',
      order: 'desc',
      page: 2,
      page_size: 12,
    })

    expect(resultado.ok).toBe(true)
    const parametros = new URL(ultimaConsulta).searchParams
    expect(parametros.get('category')).toBe('motherboard')
    expect(parametros.get('q')).toBe('b650')
    expect(parametros.get('brand')).toBe('ASUS')
    expect(parametros.get('socket')).toBe('AM5')
    expect(parametros.get('memory_type')).toBe('DDR5')
    expect(parametros.get('min_price')).toBe('100')
    expect(parametros.get('max_price')).toBe('350')
    expect(parametros.get('sort')).toBe('price')
    expect(parametros.get('order')).toBe('desc')
    expect(parametros.get('page')).toBe('2')
    expect(parametros.get('page_size')).toBe('12')
  })

  test('el detalle de una pieza devuelve sus especificaciones y faltantes', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarComponente(7)

    expect(resultado.ok).toBe(true)
    if (resultado.ok) {
      expect(resultado.data.name).toBe('Procesador sintético')
      expect(resultado.data.missing_fields).toEqual(['model_key'])
    }
  })

  test('una pieza inexistente conserva el mensaje de la API', async () => {
    process.env['API_URL'] = base
    const resultado = await consultarComponente(99)

    expect(resultado.ok).toBe(false)
    if (!resultado.ok) {
      expect(resultado.message).toBe('La pieza no existe')
    }
  })
})
