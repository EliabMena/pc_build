import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { aplicarAltaJuego, pasoPanelFps, solicitudSimulacion } from '../lib/fps'
import { FormularioJuegos } from './fps'

const SIN_PIEZAS = ['cpu', 'gpu'] as const

test('sin CPU/GPU se puede agregar un juego y el formulario sigue disponible', () => {
  const alta = aplicarAltaJuego([], 'Halo')
  expect(alta).toEqual({ juegos: ['Halo'], textoJuego: '' })
  expect(pasoPanelFps(SIN_PIEZAS, alta.juegos)).toBe('completar-piezas')

  const html = renderToStaticMarkup(
    createElement(FormularioJuegos, {
      juegos: alta.juegos,
      textoJuego: alta.textoJuego,
      resolucion: '1080p',
      calidad: 'high',
      paso: 'completar-piezas',
      onTextoJuego: () => {},
      onAgregar: () => {},
      onQuitar: () => {},
      onResolucion: () => {},
      onCalidad: () => {},
    }),
  )

  expect(html).toContain('id="juego-fps"')
  expect(html).toContain('Agregar')
  expect(html).toContain('Halo')
  expect(html).not.toContain('se habilita')
})

test('sin piezas la solicitud envía el juego para que la API responda qué falta', () => {
  expect(solicitudSimulacion([], ['Halo'], '1080p', 'high')).toEqual({
    components: [],
    games: ['Halo'],
    resolution: '1080p',
    quality: 'high',
  })
})

test('la pantalla entrega al panel el error de la consulta, no solo el estado', () => {
  const fuente = readFileSync(resolve(import.meta.dir, 'fps.tsx'), 'utf8').replace(/\s+/g, ' ')

  expect(fuente).toContain('<PanelFps informe={consulta.data ?? null}')
  expect(fuente).toContain('error={consulta.error}')
})
