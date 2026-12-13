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
      catalogo: ['Halo', 'Portal'],
      onTextoJuego: () => {},
      onAgregar: () => {},
      onQuitar: () => {},
      onResolucion: () => {},
      onCalidad: () => {},
    }),
  )

  expect(html).toContain('id="juego-fps"')
  expect(html).toContain('type="checkbox"')
  expect(html).toContain('Halo')
  expect(html).not.toContain('se habilita')
})

test('la búsqueda filtra el catálogo sin perder la selección y conserva nombres exactos', () => {
  const html = renderToStaticMarkup(createElement(FormularioJuegos, {
    juegos: ['Halo'], textoJuego: 'PORT', catalogo: ['Halo', 'Portal: Test'],
    resolucion: '1080p', calidad: 'high', onTextoJuego: () => {},
    onAgregar: () => {}, onQuitar: () => {}, onResolucion: () => {}, onCalidad: () => {},
  }))
  expect(html).toContain('Portal: Test')
  expect(html).toContain('Quitar Halo')
  expect(html.match(/type="checkbox"/g)).toHaveLength(1)
})

test('distingue carga, catálogo vacío, búsqueda vacía y error recuperable', () => {
  const props = { juegos: [], textoJuego: '', catalogo: [], resolucion: '1080p', calidad: 'high',
    onTextoJuego: () => {}, onAgregar: () => {}, onQuitar: () => {}, onResolucion: () => {}, onCalidad: () => {}, onReintentar: () => {} }
  expect(renderToStaticMarkup(createElement(FormularioJuegos, { ...props, estadoCatalogo: 'cargando' }))).toContain('Cargando juegos')
  expect(renderToStaticMarkup(createElement(FormularioJuegos, props))).toContain('No hay juegos disponibles')
  expect(renderToStaticMarkup(createElement(FormularioJuegos, { ...props, catalogo: ['Halo'], textoJuego: 'xyz' }))).toContain('No hay coincidencias')
  const error = renderToStaticMarkup(createElement(FormularioJuegos, { ...props, estadoCatalogo: 'error' }))
  expect(error).toContain('role="alert"')
  expect(error).toContain('Reintentar')
})

test('un error de actualización conserva juegos disponibles y seleccionados', () => {
  const html = renderToStaticMarkup(createElement(FormularioJuegos, {
    juegos: ['Halo'], textoJuego: '', catalogo: ['Halo', 'Portal'],
    estadoCatalogo: 'error-actualizacion', resolucion: '1080p', calidad: 'high',
    onTextoJuego: () => {}, onAgregar: () => {}, onQuitar: () => {},
    onResolucion: () => {}, onCalidad: () => {}, onReintentar: () => {},
  }))
  expect(html).toContain('No se pudo actualizar')
  expect(html).toContain('Reintentar')
  expect(html).toContain('Juegos del catálogo')
  expect(html).toContain('Portal')
  expect(html).toContain('checked=""')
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
