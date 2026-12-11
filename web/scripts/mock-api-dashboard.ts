/**
 * API simulada del dashboard para revisión visual (ui-review L1).
 *
 * No usa PostgreSQL ni la API real: sirve únicamente las respuestas agregadas
 * que la pantalla consume. Uso:
 *
 *   bun web/scripts/mock-api-dashboard.ts --port 8082 --mode data
 *   bun web/scripts/mock-api-dashboard.ts --port 8082 --mode parcial
 *   bun web/scripts/mock-api-dashboard.ts --port 8082 --mode vacio
 *
 * Luego: API_URL=http://localhost:8082 bunx vite dev --port 3101
 */
import type { components } from '../src/api/schema'

type DashboardReport = components['schemas']['DashboardReport']

const SIN_DATOS: DashboardReport = {
  budget_ranges: [
    { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 0 },
    { label: '500 a 999 USD', min_price: 500, max_price: 1000, configurations: 0 },
    { label: '1000 a 1499 USD', min_price: 1000, max_price: 1500, configurations: 0 },
    { label: '3000 USD o más', min_price: 3000, max_price: null, configurations: 0 },
  ],
  compatibility_errors: [],
  data_coverage: { direct: 0, estimated: 0, extrapolated: 0, insufficient: 0, total: 0 },
  most_queried_games: [],
  most_selected_components: [],
  notes: ['El panel solo muestra datos agregados y anónimos: no incluye datos personales.'],
}

const FIXTURES: Record<string, DashboardReport> = {
  data: {
    budget_ranges: [
      { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 12 },
      { label: '500 a 999 USD', min_price: 500, max_price: 1000, configurations: 7 },
      { label: '1000 a 1499 USD', min_price: 1000, max_price: 1500, configurations: 3 },
      { label: '3000 USD o más', min_price: 3000, max_price: null, configurations: 0 },
    ],
    compatibility_errors: [
      { code: 'gpu_length', occurrences: 9, rule: 6 },
      { code: 'memory_type', occurrences: 4, rule: 3 },
      { code: 'psu_power', occurrences: 1, rule: 9 },
    ],
    data_coverage: { direct: 40, estimated: 25, extrapolated: 10, insufficient: 5, total: 80 },
    most_queried_games: [
      { game: 'Cyberpunk 2077', queries: 21 },
      { game: 'Counter-Strike 2', queries: 14 },
    ],
    most_selected_components: [
      { category: 'gpu', component_id: 1, name: 'GeForce RTX 4070', selections: 8 },
      { category: 'cpu', component_id: 2, name: 'Ryzen 7 7800X3D', selections: 6 },
    ],
    notes: ['El panel solo muestra datos agregados y anónimos: no incluye datos personales.'],
  },
  parcial: {
    ...SIN_DATOS,
    compatibility_errors: [{ code: 'gpu_length', occurrences: 3, rule: 6 }],
    most_selected_components: [
      { category: 'gpu', component_id: 1, name: 'GeForce RTX 4070', selections: 5 },
    ],
  },
  vacio: SIN_DATOS,
}

function leerArgumento(nombre: string): string | undefined {
  const indice = process.argv.indexOf(`--${nombre}`)
  return indice === -1 ? undefined : process.argv[indice + 1]
}

const modo = leerArgumento('mode') ?? 'data'
const puerto = Number(leerArgumento('port') ?? '8082')
const fixture = FIXTURES[modo]

if (fixture === undefined) {
  console.error(`Modo desconocido: ${modo}. Usa data, parcial o vacio.`)
  process.exit(1)
}

Bun.serve({
  port: puerto,
  fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/dashboard') {
      return Response.json(fixture)
    }
    if (url.pathname === '/health') {
      return Response.json({ status: 'ok', database: 'ok' })
    }
    return new Response('not found', { status: 404 })
  },
})

console.log(`mock dashboard en http://localhost:${puerto} (modo ${modo})`)
