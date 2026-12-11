/**
 * API simulada de Comparar para revisión visual (ui-review L3).
 *
 * No usa PostgreSQL ni la API real: sirve configuraciones y el informe de
 * costo-beneficio que la pantalla consume. Uso:
 *
 *   bun web/scripts/mock-api-comparar.ts --port 8084 --mode data
 *   bun web/scripts/mock-api-comparar.ts --port 8084 --mode error
 *
 * Luego: API_URL=http://localhost:8084 bunx vite dev --port 3103
 * Abrir /comparar y pegar los enlaces de las configuraciones de ejemplo:
 *   http://localhost:3103/configuracion/11111111-1111-4111-8111-111111111111
 *   http://localhost:3103/configuracion/22222222-2222-4222-8222-222222222222
 */
import type { components } from '../src/api/schema'

type Configuration = components['schemas']['Configuration']
type ComponentSummary = components['schemas']['ComponentSummary']
type ValueComparisonReport = components['schemas']['ValueComparisonReport']
type ValueConfigurationInput = components['schemas']['ValueConfigurationInput']
type ValueReport = components['schemas']['ValueReport']

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

function pieza(
  id: number,
  category: ComponentSummary['category'],
  name: string,
  brand: string,
  price: number,
): ComponentSummary {
  return {
    brand,
    category,
    id,
    key_specs: [],
    model_key: null,
    name,
    reference_price: price,
  }
}

function configuracion(
  publicId: string,
  cpu: ComponentSummary,
  gpu: ComponentSummary,
  total: number,
): Configuration {
  return {
    public_id: publicId,
    components: [
      { category: 'cpu', component: cpu, modules: null, quantity: 1 },
      { category: 'gpu', component: gpu, modules: null, quantity: 1 },
    ],
    summary: {
      consumption_complete: true,
      consumption_partial: false,
      estimated_consumption_w: 360,
      missing_consumption: [],
      missing_prices: [],
      price_complete: true,
      total_price: total,
    },
  }
}

const CPU_A = pieza(1, 'cpu', 'Ryzen 7 7800X3D', 'AMD', 420)
const GPU_A = pieza(2, 'gpu', 'GeForce RTX 4070', 'NVIDIA', 600)
const CPU_B = pieza(3, 'cpu', 'Core i5-13400F', 'Intel', 180)
const GPU_B = pieza(4, 'gpu', 'Radeon RX 7600', 'AMD', 280)
const CPU_C = pieza(5, 'cpu', 'Ryzen 5 7600', 'AMD', 210)
const GPU_C = pieza(6, 'gpu', 'GeForce RTX 4060', 'NVIDIA', 330)

export const CONFIGURACIONES: Record<string, Configuration> = {
  [A]: configuracion(A, CPU_A, GPU_A, 1245.6),
  [B]: configuracion(B, CPU_B, GPU_B, 985.4),
  [C]: configuracion(C, CPU_C, GPU_C, 1105.2),
}

function reporteBase(): ValueReport {
  return {
    compatibility: 'compatible',
    games: [],
    label: null,
    missing_performance: [],
    missing_prices: [],
    performance: [
      {
        category: 'cpu',
        component_id: 1,
        name: 'Ryzen 7 7800X3D',
        points: 1000,
        reference_price: 420,
        price_per_point: 0.42,
      },
      {
        category: 'gpu',
        component_id: 2,
        name: 'GeForce RTX 4070',
        points: 2000,
        reference_price: 600,
        price_per_point: 0.3,
      },
    ],
    performance_points: 3000,
    price_per_point: 0.415,
    price_status: 'completo',
    suggestions: [],
    total_price: 1245.6,
  }
}

const JUEGO = 'Cyberpunk 2077'

function reporteA(): ValueReport {
  return {
    ...reporteBase(),
    compatibility: 'compatible',
    games: [
      {
        confidence: 'media',
        fps: { min: 58, point: 65, max: 72 },
        game: JUEGO,
        label: 'Estimado',
        message: 'Estimado desde puntajes del dataset.',
        price_per_fps: 19.16,
        status: 'ok',
      },
    ],
    suggestions: [
      {
        category: 'gpu',
        current: {
          category: 'gpu',
          component_id: 2,
          name: 'GeForce RTX 4070',
          points: 2000,
          price_per_point: 0.3,
          reference_price: 600,
        },
        alternative: {
          category: 'gpu',
          component_id: 6,
          name: 'GeForce RTX 4060',
          points: 1800,
          price_per_point: 0.18,
          reference_price: 330,
        },
        improvement_percent: 18.4,
        compatibility: 'compatible_con_advertencias',
        message:
          'Cambiar GeForce RTX 4070 por GeForce RTX 4060 mejora la relación precio/rendimiento un 18.4 % y conserva la compatibilidad validada, con advertencias.',
      },
    ],
  }
}

function reporteB(): ValueReport {
  return {
    ...reporteBase(),
    compatibility: 'compatible_con_advertencias',
    games: [
      {
        confidence: 'baja',
        fps: { min: 45, point: 52, max: 59 },
        game: JUEGO,
        label: 'Estimado',
        message: 'Estimado desde puntajes del dataset.',
        price_per_fps: 22.65,
        status: 'ok',
      },
    ],
    performance: [
      {
        category: 'cpu',
        component_id: 3,
        name: 'Core i5-13400F',
        points: 750,
        reference_price: 180,
        price_per_point: 0.24,
      },
      {
        category: 'gpu',
        component_id: 4,
        name: 'Radeon RX 7600',
        points: 1500,
        reference_price: 280,
        price_per_point: 0.19,
      },
    ],
    performance_points: 2250,
    price_per_point: 0.31,
    total_price: 985.4,
  }
}

const REPORTES: readonly ValueReport[] = [reporteA(), reporteB()]

function firmaComponentes(configuracion: ValueConfigurationInput): string {
  return (configuracion.components ?? [])
    .flatMap((linea) =>
      linea.category === undefined || linea.component_id === undefined
        ? []
        : [`${linea.category}:${linea.component_id}`],
    )
    .sort()
    .join('|')
}

function firmaReporte(reporte: ValueReport): string {
  return reporte.performance
    .map((pieza) => `${pieza.category}:${pieza.component_id}`)
    .sort()
    .join('|')
}

/**
 * Informe con una entrada por configuración solicitada.
 *
 * Usa el informe de ejemplo cuyas piezas coinciden; si no hay coincidencia,
 * conserva el orden de la petición con la plantilla de esa posición.
 */
export function construirInforme(
  configuraciones: readonly ValueConfigurationInput[],
): ValueComparisonReport {
  const configurations = configuraciones.map((configuracion, indice) => {
    const firma = firmaComponentes(configuracion)
    const plantilla =
      REPORTES.find((reporte) => firmaReporte(reporte) === firma) ??
      REPORTES[indice] ??
      REPORTES[0]
    return {
      ...plantilla,
      label: configuracion.label ?? null,
    }
  })

  return {
    configurations,
    notes: [
      'Los precios son de referencia y provienen del dataset.',
      'El precio por FPS usa el FPS central estimado de cada juego.',
    ],
    quality: 'high',
    resolution: '1920x1080',
  }
}

/** Respuesta del POST; conserva el modo de error de la revisión visual. */
export function respuestaComparacion(
  modo: string,
  configuraciones: readonly ValueConfigurationInput[],
): Response {
  if (modo === 'error') {
    return Response.json(
      { code: 'internal', message: 'No se pudo comparar.' },
      { status: 500 },
    )
  }
  return Response.json(construirInforme(configuraciones))
}

function leerArgumento(nombre: string): string | undefined {
  const indice = process.argv.indexOf(`--${nombre}`)
  return indice === -1 ? undefined : process.argv[indice + 1]
}

const modo = leerArgumento('mode') ?? 'data'
const puerto = Number(leerArgumento('port') ?? '8084')

if (import.meta.main) {
  Bun.serve({
    port: puerto,
    async fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === '/health') {
        return Response.json({ status: 'ok', database: 'ok' })
      }
      if (url.pathname.startsWith('/configurations/') && request.method === 'GET') {
        const publicId = url.pathname.slice('/configurations/'.length)
        const encontrada = CONFIGURACIONES[publicId]
        if (encontrada === undefined) {
          return Response.json(
            { code: 'not_found', message: 'La configuración no existe.' },
            { status: 404 },
          )
        }
        return Response.json(encontrada)
      }
      if (url.pathname === '/value/comparisons' && request.method === 'POST') {
        const cuerpo = (await request.json().catch(() => ({}))) as {
          configurations?: readonly ValueConfigurationInput[]
        }
        return respuestaComparacion(modo, cuerpo.configurations ?? [])
      }
      return new Response('not found', { status: 404 })
    },
  })

  console.log(`API simulada de Comparar en http://localhost:${puerto} (modo ${modo})`)
}
