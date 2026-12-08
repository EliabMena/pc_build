import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ContenidoVisor, Visor, elegirVista } from './visor'

test('en el servidor el visor no renderiza la escena: solo prepara la carga', () => {
  const html = renderToStaticMarkup(
    createElement(Visor, { clave: 'case_midtower', piezas: [] }),
  )

  expect(html).toContain('Preparando el visor 3D')
  expect(html).toContain('role="status"')
  expect(html).not.toContain('<canvas')
  expect(html).not.toContain('Cargando visor 3D')
})

test('si el renderizador 3D falla al iniciar, muestra la vista 2D y no un error', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      clave: 'case_midtower',
      piezas: [{ nombre: 'Gabinete sintético', categoria: 'case' }],
      soporte: true,
      fallo3d: true,
      alFallar3d: () => {},
    }),
  )

  expect(html).toContain('Tu navegador no puede mostrar la vista 3D')
  expect(html).toContain('Gabinete sintético')
  expect(html).not.toContain('No se pudo cargar el visor 3D')
  expect(html).not.toContain('Cargando visor 3D')
})

test('el fallo del renderizador pesa más que el soporte detectado', () => {
  expect(elegirVista(true, false)).toBe('3d')
  expect(elegirVista(true, true)).toBe('2d')
  expect(elegirVista(false, false)).toBe('2d')
  expect(elegirVista(null, false)).toBe('preparando')
})
