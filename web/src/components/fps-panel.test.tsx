import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { PanelFps } from './fps-panel'

type SimulationReport = components['schemas']['SimulationReport']
type GameEstimate = components['schemas']['GameEstimate']

const NOTA = 'Los valores son aproximados y provienen de datasets públicos.'

function estimacion(parcial: Partial<GameEstimate> = {}): GameEstimate {
  return {
    game: 'Juego sintético',
    status: 'ok',
    origin: 'direct',
    bottleneck_note: 'La GPU marca el ritmo en esta configuración.',
    message: 'Dato directo del dataset.',
    label: 'Estimado',
    fps: { min: 61.4, point: 72.6, max: 84.6 },
    confidence: 'alta',
    classification: 'fluido',
    bottleneck: 'gpu',
    ...parcial,
  }
}

function informe(results: GameEstimate[], missing: SimulationReport['missing'] = []): SimulationReport {
  return {
    resolution: '1920x1080',
    quality: 'high',
    missing,
    results,
    notes: [NOTA],
  }
}

test('muestra el rango con etiqueta, confianza, clasificación y cuello de botella de la API', () => {
  const html = renderToStaticMarkup(createElement(PanelFps, { informe: informe([estimacion()]) }))

  expect(html).toContain('61–85 FPS')
  expect(html).toContain('Estimado')
  expect(html).toContain('Confianza alta')
  expect(html).toContain('Fluido')
  expect(html).toContain('Limitado por GPU')
  expect(html).toContain('La GPU marca el ritmo en esta configuración.')
})

test('sin datos suficientes no muestra FPS ni etiqueta de estimación para ese juego', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: informe([
        estimacion({
          status: 'insufficient',
          origin: 'insufficient',
          message: 'La GPU no tiene datos para este juego.',
          label: null,
          fps: null,
          confidence: null,
          classification: null,
          bottleneck: null,
          bottleneck_note: 'Sin datos suficientes para estimar el cuello de botella.',
        }),
      ]),
    }),
  )

  expect(html).toContain('Sin datos suficientes')
  expect(html).toContain('La GPU no tiene datos para este juego.')
  expect(html).not.toContain('61–85 FPS')
  expect(html).not.toContain('>Estimado<')
})

function sinDatos(game: string, message: string): GameEstimate {
  return estimacion({
    game,
    status: 'insufficient',
    origin: 'insufficient',
    message,
    label: null,
    fps: null,
    confidence: null,
    classification: null,
    bottleneck: null,
    bottleneck_note: 'Sin datos suficientes para estimar el cuello de botella.',
  })
}

test('con varios resultados sin FPS conserva el motivo distinto de cada uno aunque falten CPU/GPU', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: informe(
        [
          sinDatos(
            'Halo',
            'Sin datos suficientes: la GPU no tiene puntaje de rendimiento y no hay dato directo. Falta la CPU en la configuración.',
          ),
          sinDatos(
            'Doom',
            'Sin datos suficientes: el juego/resolución/calidad no tiene datos suficientes. Falta la CPU en la configuración.',
          ),
        ],
        ['cpu', 'gpu'],
      ),
    }),
  )

  expect(html.match(/Faltan piezas para estimar los FPS/g)?.length).toBe(1)
  expect(html).toContain('Halo')
  expect(html).toContain('Doom')
  expect(html).toContain('la GPU no tiene puntaje de rendimiento y no hay dato directo')
  expect(html).toContain('el juego/resolución/calidad no tiene datos suficientes')
  expect(html.match(/Sin datos suficientes/g)?.length).toBeGreaterThanOrEqual(2)
})

test('conserva el mensaje completo del backend aunque repita piezas faltantes', () => {
  const mensaje =
    'Sin datos suficientes: falta la GPU en la configuración. Falta la CPU en la configuración.'
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: informe([sinDatos('Halo', mensaje)], ['cpu', 'gpu']),
    }),
  )

  expect(html).toContain(mensaje)
  expect(html).toContain('Sin datos suficientes')
})

test('si la API informa piezas faltantes lo dice sin duplicar acciones', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: informe([estimacion()], ['cpu', 'gpu']),
    }),
  )

  expect(html).toContain('Faltan piezas para estimar los FPS')
  expect(html).toContain('Procesador y Tarjeta gráfica')
  expect(html).not.toContain('href="/catalogo')
  expect(html).not.toContain('href="/armador"')
})

test('la nota de dataset es permanente aunque la API no la repita', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, { informe: { ...informe([]), notes: [] } }),
  )

  expect(html).toContain(NOTA)
})

test('sin informe explica que hace falta elegir juegos', () => {
  const html = renderToStaticMarkup(createElement(PanelFps, { informe: null }))

  expect(html).toContain('Elige al menos un juego')
  expect(html).not.toContain('FPS</')
})

test('un juego sin datos suficientes no muestra rango ni barra de clasificación', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: informe([sinDatos('Halo', 'Sin datos suficientes: falta la GPU.')]),
    }),
  )

  expect(html).toContain('Sin datos suficientes')
  expect(html).not.toMatch(/\d+–\d+ FPS/)
  expect(html).not.toContain('data-barra-clasificacion')
})

test('un juego con rango conserva la barra de clasificación', () => {
  const html = renderToStaticMarkup(createElement(PanelFps, { informe: informe([estimacion()]) }))

  expect(html).toContain('data-barra-clasificacion')
})

test('mientras estima lo dice como estado y no como resultado', () => {
  const html = renderToStaticMarkup(createElement(PanelFps, { informe: null, estado: 'cargando' }))

  expect(html).toContain('Estimando FPS…')
  expect(html).toContain('role="status"')
  expect(html).toContain('size-2 shrink-0 bg-primary')
  expect(html).not.toContain('rounded-full')
  expect(html).not.toContain('animate-spin')
})

test('si la estimación falla lo informa sin detalle técnico', () => {
  const html = renderToStaticMarkup(createElement(PanelFps, { informe: null, estado: 'error' }))

  expect(html).toContain('No se pudieron estimar los FPS')
  expect(html).toContain('role="alert"')
})

test('si la estimación falla ofrece reintentar cuando hay acción disponible', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, { informe: null, estado: 'error', onReintentar: () => {} }),
  )

  expect(html).toContain('Reintentar')
  expect(html).toContain('type="button"')
  expect(html).toContain('role="alert"')
})

test('si la API explica el fallo muestra su mensaje de usuario', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: null,
      estado: 'error',
      error: new Error('No se pudo simular.'),
    }),
  )

  expect(html).toContain('No se pudo simular.')
  expect(html).not.toContain('Revisa la conexión')
})

test('si el fallo es de red lo explica sin detalle técnico', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, {
      informe: null,
      estado: 'error',
      error: new Error('fetch failed'),
    }),
  )

  expect(html).toContain('No se pudo conectar con la API')
  expect(html).not.toContain('fetch failed')
})

test('un rango sin confianza lo dice en lugar de omitirla', () => {
  const html = renderToStaticMarkup(
    createElement(PanelFps, { informe: informe([estimacion({ confidence: null })]) }),
  )

  expect(html).toContain('61–85 FPS')
  expect(html).toContain('Confianza no informada')
  expect(html).not.toContain('Confianza alta')
})
