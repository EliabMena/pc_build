import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  AvisoPiezaNoCargada,
  AvisoSinVisor,
  AvisosRam,
  ContenidoVisor,
  Visor,
  elegirVista,
  aplicarVistaCamaraSiRepetida,
  destinosVisor,
  debeRecuperarFocoControles,
} from './visor'
import { piezasEnVisor } from './configuracion'

const PIEZAS = piezasEnVisor([
  { category: 'case', quantity: 1, model_key: 'case_midtower' },
  { category: 'cpu', quantity: 1, model_key: 'cpu_amd' },
])

test('en el servidor el visor no renderiza la escena: solo prepara la carga', () => {
  const html = renderToStaticMarkup(
    createElement(Visor, {
      piezas: [{ category: 'case', quantity: 1, model_key: 'case_midtower' }],
    }),
  )

  expect(html).toContain('Preparando el visor 3D')
  expect(html).toContain('role="status"')
  expect(html).not.toContain('<canvas')
  expect(html).not.toContain('Cargando visor 3D')
})

test('los portales cambian entre anclajes móviles y de escritorio', () => {
  expect(destinosVisor(false)).toEqual({
    visor: 'armador-slot-visor-movil',
    controles: 'armador-slot-controles-movil',
  })
  expect(destinosVisor(true)).toEqual({
    visor: 'armador-slot-visor-escritorio',
    controles: 'armador-slot-controles-escritorio',
  })
})

test('recupera foco de controles ocultos solo si el documento aún está enfocado', () => {
  expect(debeRecuperarFocoControles(false, true, true)).toBe(true)
  expect(debeRecuperarFocoControles(true, false, true)).toBe(true)
  expect(debeRecuperarFocoControles(false, true, false)).toBe(false)
  expect(debeRecuperarFocoControles(false, false, true)).toBe(false)
})

test('volver a elegir la cámara activa la restablece aunque el estado no cambie', () => {
  const aplicadas: string[] = []

  aplicarVistaCamaraSiRepetida('frontal', 'frontal', (vista) => aplicadas.push(vista))

  expect(aplicadas).toEqual(['frontal'])
})

test('el panel de controles acompaña al visor sin ocultarlo', () => {
  const html = renderToStaticMarkup(
    createElement(Visor, {
      piezas: [{ category: 'case', quantity: 1, model_key: 'case_midtower' }],
    }),
  )

  expect(html).toContain('armador-visor')
  expect(html).toContain('armador-controles')
  expect(html).toContain('Controles de vista')
  expect(html).toContain('Cámara')
  expect(html).not.toContain('Ocultar')
  expect(html).toContain('armador-controles-toggle')
  expect(html).toContain('armador-controles-panel')
  expect(html).toContain('data-abierto="false"')
  expect(html).toContain('aria-expanded="false"')
  expect(html.indexOf('armador-visor')).toBeLessThan(html.indexOf('armador-controles'))
})

test('sin WebGL el visor avisa que no está disponible y no dibuja alternativa', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      piezas: PIEZAS,
      soporte: false,
      falloWebgl: false,
      falloPieza: false,
      alFallarWebgl: () => {},
      alFallarPieza: () => {},
      alRecuperarPieza: () => {},
    }),
  )

  expect(html).toContain('Visor 3D no disponible')
  expect(html).toContain('role="alert"')
  expect(html).not.toContain('<canvas')
  expect(html).not.toContain('<ul')
})

test('si el renderizador 3D falla, muestra el mismo aviso sin listar piezas', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      piezas: PIEZAS,
      soporte: true,
      falloWebgl: true,
      falloPieza: false,
      alFallarWebgl: () => {},
      alFallarPieza: () => {},
      alRecuperarPieza: () => {},
    }),
  )

  expect(html).toContain('Visor 3D no disponible')
  expect(html).not.toContain('Cargando visor 3D')
  expect(html).not.toContain('<canvas')
})

test('sin piezas el visor conserva su área y explica el vacío', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      piezas: [],
      soporte: true,
      falloWebgl: false,
      falloPieza: false,
      alFallarWebgl: () => {},
      alFallarPieza: () => {},
      alRecuperarPieza: () => {},
    }),
  )

  expect(html).toContain('Aún no hay piezas para montar')
  expect(html).toContain('Elige una pieza en los espacios')
  expect(html).not.toContain('visible')
})

test('un fallo de carga de pieza avisa sin desmontar el visor', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      piezas: PIEZAS,
      soporte: true,
      falloWebgl: false,
      falloPieza: true,
      alFallarWebgl: () => {},
      alFallarPieza: () => {},
      alRecuperarPieza: () => {},
    }),
  )

  expect(html).toContain('Cargando visor 3D')
  expect(html).not.toContain('Visor 3D no disponible')
  expect(html).toContain('No se pudo cargar una pieza')
  expect(html).toContain('Quita esa pieza para recuperar la escena')
})

test('el aviso de pieza fallida no promete compatibilidad ni vista alternativa', () => {
  const html = renderToStaticMarkup(createElement(AvisoPiezaNoCargada))

  expect(html).toContain('role="alert"')
  expect(html).not.toContain('compatible')
  expect(html).not.toContain('vista 2D')
})

test('con soporte el visor carga la escena 3D', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      piezas: PIEZAS,
      soporte: true,
      falloWebgl: false,
      falloPieza: false,
      alFallarWebgl: () => {},
      alFallarPieza: () => {},
      alRecuperarPieza: () => {},
    }),
  )

  expect(html).toContain('Cargando visor 3D')
  expect(html).not.toContain('Visor 3D no disponible')
})

test('el aviso no promete alternativas ni compatibilidad', () => {
  const html = renderToStaticMarkup(createElement(AvisoSinVisor))

  expect(html).toContain('Visor 3D no disponible')
  expect(html).not.toContain('vista 2D')
  expect(html).not.toContain('lista de piezas')
})

test('más de cuatro módulos avisa representación incompleta sin hablar de compatibilidad', () => {
  const html = renderToStaticMarkup(
    createElement(ContenidoVisor, {
      piezas: PIEZAS,
      avisos: [{ tipo: 'ram-representacion-incompleta', modulos: 6 }],
      soporte: true,
      falloWebgl: false,
      falloPieza: false,
      alFallarWebgl: () => {},
      alFallarPieza: () => {},
      alRecuperarPieza: () => {},
    }),
  )

  expect(html).toContain('Se dibujan 4 de 6 módulos de RAM')
  expect(html).toContain('representación está incompleta')
  expect(html).not.toContain('compatible')
})

test('sin módulos declarados avisa que faltan datos y no inventa cantidad', () => {
  const html = renderToStaticMarkup(
    createElement(AvisosRam, { avisos: [{ tipo: 'ram-sin-datos' }] }),
  )

  expect(html).toContain('Sin datos suficientes para dibujar los módulos de RAM')
  expect(html).not.toContain('compatible')
  expect(html).not.toContain('NaN')
})

test('el fallo del renderizador pesa más que el soporte detectado', () => {
  expect(elegirVista(true, false)).toBe('3d')
  expect(elegirVista(true, true)).toBe('no-disponible')
  expect(elegirVista(false, false)).toBe('no-disponible')
  expect(elegirVista(null, false)).toBe('preparando')
})
