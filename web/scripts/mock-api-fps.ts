/**
 * API simulada del panel de FPS para revisión visual (ui-review L2).
 *
 * No usa PostgreSQL ni la API real: sirve solo las respuestas del simulador
 * que la pantalla consume, de forma determinista. Uso:
 *
 *   bun web/scripts/mock-api-fps.ts --port 8083 --mode data
 *   bun web/scripts/mock-api-fps.ts --port 8083 --mode sin-datos
 *   bun web/scripts/mock-api-fps.ts --port 8083 --mode error
 *
 * Luego: API_URL=http://localhost:8083 bunx vite dev --port 3102
 */
import type { components } from '../src/api/schema'

type SimulationReport = components['schemas']['SimulationReport']
type GameEstimate = components['schemas']['GameEstimate']
type Categoria = components['schemas']['Category']

const NOTA = 'Los valores son aproximados y provienen de datasets públicos.'

const ESTIMACIONES: Record<string, GameEstimate> = {
  'Cyberpunk 2077': {
    game: 'Cyberpunk 2077',
    status: 'ok',
    origin: 'estimated',
    bottleneck_note: 'La GPU marca el ritmo en esta configuración.',
    message: 'Estimado desde puntajes del dataset.',
    label: 'Estimado',
    fps: { min: 58, point: 65, max: 72 },
    confidence: 'media',
    classification: 'fluido',
    bottleneck: 'gpu',
  },
  'Counter-Strike 2': {
    game: 'Counter-Strike 2',
    status: 'ok',
    origin: 'direct',
    bottleneck_note: 'La CPU limita la tasa en este juego.',
    message: 'Dato directo del dataset.',
    label: 'Estimado',
    fps: { min: 120, point: 143, max: 167 },
    confidence: 'alta',
    classification: 'alta_tasa_refresco',
    bottleneck: 'cpu',
  },
}

function sinDatos(game: string, motivo: string): GameEstimate {
  return {
    game,
    status: 'insufficient',
    origin: 'insufficient',
    bottleneck_note: 'Sin datos suficientes para estimar el cuello de botella.',
    message: `Sin datos suficientes: ${motivo}`,
    label: null,
    fps: null,
    confidence: null,
    classification: null,
    bottleneck: null,
  }
}

function leerArgumento(nombre: string): string | undefined {
  const indice = process.argv.indexOf(`--${nombre}`)
  return indice === -1 ? undefined : process.argv[indice + 1]
}

const modo = leerArgumento('mode') ?? 'data'
const puerto = Number(leerArgumento('port') ?? '8083')

interface CuerpoSimulacion {
  components?: { category: string }[]
  games?: string[]
  quality?: string | null
  resolution?: string | null
}

function respuesta(cuerpo: CuerpoSimulacion): SimulationReport {
  const juegos = cuerpo.games ?? []
  const categorias = new Set((cuerpo.components ?? []).map((linea) => linea.category))
  const missing: Categoria[] = []
  if (!categorias.has('cpu')) {
    missing.push('cpu')
  }
  if (!categorias.has('gpu')) {
    missing.push('gpu')
  }

  let results: GameEstimate[]
  if (modo === 'sin-datos') {
    results = juegos.map((juego) => sinDatos(juego, 'no hay puntajes para este juego.'))
  } else if (missing.length > 0) {
    const motivo = `falta ${missing.map((categoria) => (categoria === 'cpu' ? 'la CPU' : 'la GPU')).join(' y ')} en la configuración.`
    results = juegos.map((juego) => sinDatos(juego, motivo))
  } else {
    results = juegos.map(
      (juego) => ESTIMACIONES[juego] ?? sinDatos(juego, 'no hay puntajes para este juego.'),
    )
  }

  return {
    resolution: cuerpo.resolution === '1440p' ? '2560x1440' : cuerpo.resolution === '4K' ? '3840x2160' : '1920x1080',
    quality: cuerpo.quality ?? 'high',
    missing,
    results,
    notes: [NOTA],
  }
}

Bun.serve({
  port: puerto,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/health') {
      return Response.json({ status: 'ok', database: 'ok' })
    }
    if (url.pathname === '/fps/simulations' && request.method === 'POST') {
      if (modo === 'error') {
        return Response.json(
          { code: 'internal', message: 'No se pudo simular.' },
          { status: 500 },
        )
      }
      const cuerpo = (await request.json()) as CuerpoSimulacion
      return Response.json(respuesta(cuerpo))
    }
    return new Response('not found', { status: 404 })
  },
})

console.log(`API simulada de FPS en http://localhost:${puerto} (modo ${modo})`)
