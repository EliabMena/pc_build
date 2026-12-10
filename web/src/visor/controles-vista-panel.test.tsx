/** Panel de controles de vista (spec 4.6): etiquetas, estado y captura. */
import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CONTROLES_INICIALES, elegirVistaMontaje } from './controles-vista'
import { PanelControlesVista } from './controles-vista-panel'

function panel(extra: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(PanelControlesVista, {
      estado: CONTROLES_INICIALES,
      puedeAislar: true,
      alAlternar: () => {},
      alElegirVista: () => {},
      alCapturar: () => {},
      ...extra,
    }),
  )
}

test('el panel muestra todos los controles de la spec en español', () => {
  const html = panel()

  for (const etiqueta of [
    'Panel de vidrio',
    'Cables',
    'Ventiladores',
    'RGB',
    'Giro automático',
    'Conjunto',
    'Despiece',
    'Pieza sola',
    'Descargar captura',
  ]) {
    expect(html).toContain(etiqueta)
  }
  expect(html).toContain('aria-label="Controles de vista"')
  expect(html).toContain('aria-label="Modo de vista"')
})

test('el panel se divide en Cámara, Modo, Capas y Acciones con regla de 2px', () => {
  const html = panel()

  for (const seccion of ['Cámara', 'Modo', 'Capas', 'Acciones']) {
    expect(html).toContain(seccion)
  }
  expect(html).toContain('border-t-2')
  expect(html).not.toContain('rounded-full')
  expect(html).not.toContain('aria-label="Controles de vista" class="rounded')
})

test('los interruptores reflejan su estado y usan área táctil de 44 px', () => {
  const html = panel({
    estado: elegirVistaMontaje(
      { ...CONTROLES_INICIALES, vidrio: false, giroAutomatico: true },
      'despiece',
    ),
  })

  expect(html).toContain('min-h-11')
  expect(html).toMatch(/Panel de vidrio/)
  expect(html).toContain('aria-pressed="true"')
  expect(html).toContain('Despiece')
})

test('las cámaras se eligen en un selector compacto con todas las vistas', () => {
  const html = panel()

  expect(html).toContain('<select')
  expect(html).toContain('id="camara-predefinida"')
  expect(html).toContain('Cámara predefinida')
  expect(html).toContain('Recentrar')
  expect(html).not.toContain('Cámaras predefinidas')
  expect((html.match(/<option/g) ?? []).length).toBe(9)
  for (const etiqueta of [
    '3/4',
    'Frontal',
    'Lateral',
    'Trasera',
    'Socket',
    'GPU',
    'RAM',
    'Almacenamiento',
    'Cables',
  ]) {
    expect(html).toContain(`>${etiqueta}</option>`)
  }
})

test('pieza sola se deshabilita si no hay ninguna pieza que aislar', () => {
  const html = panel({ puedeAislar: false })
  expect(html).toContain('disabled')
  expect(html).toContain('Agrega una pieza para verla sola.')
})

test('la captura informa su resultado sin prometer nada más', () => {
  const html = panel({ mensajeCaptura: 'Captura descargada.' })
  expect(html).toContain('role="status"')
  expect(html).toContain('Captura descargada.')
  expect(html).not.toContain('compatible')
})
