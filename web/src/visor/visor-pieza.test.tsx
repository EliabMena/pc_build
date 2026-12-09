import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { etiquetaModelo } from './registro'
import { ContenidoVisorPieza, VisorPieza } from './visor-pieza'

test('en el servidor el visor de pieza solo prepara la carga', () => {
  const html = renderToStaticMarkup(
    createElement(VisorPieza, {
      categoria: 'gpu',
      modelKey: 'gpu_amd',
      nombre: 'Tarjeta de prueba',
    }),
  )

  expect(html).toContain('Preparando el visor 3D')
  expect(html).toContain('role="status"')
  expect(html).not.toContain('<canvas')
  expect(html).not.toContain('Cargando modelo 3D')
})

test('sin WebGL el visor de pieza avisa y no dibuja alternativa', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisorPieza, {
      soporte: false,
      falloWebgl: false,
      categoria: 'gpu',
      clave: 'gpu_amd',
      etiqueta: 'Tarjeta AMD',
      nombre: 'Tarjeta de prueba',
      alFallarWebgl: () => {},
    }),
  )

  expect(html).toContain('Visor 3D no disponible')
  expect(html).toContain('role="alert"')
  expect(html).not.toContain('<canvas')
  expect(html).not.toContain('vista 2D')
})

test('con soporte carga el modelo individual del tipo de pieza', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisorPieza, {
      soporte: true,
      falloWebgl: false,
      categoria: 'gpu',
      clave: 'gpu_amd',
      etiqueta: 'Tarjeta AMD',
      nombre: 'Tarjeta de prueba',
      alFallarWebgl: () => {},
    }),
  )

  expect(html).toContain('Cargando modelo 3D')
  expect(html).not.toContain('Visor 3D no disponible')
  expect(html).toContain('Modelo 3D del tipo de pieza')
  expect(html).toContain('Tarjeta AMD')
})

test('la etiqueta del modelo sale del registro, no del nombre del producto', () => {
  expect(etiquetaModelo('gpu_amd')).toBe('Tarjeta AMD')
  expect(etiquetaModelo('case_midtower')).toBe('Gabinete media torre')
  expect(etiquetaModelo('gpu_amd')).not.toContain('Tarjeta de prueba')
})
