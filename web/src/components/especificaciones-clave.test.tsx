import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { EspecificacionesClave } from './especificaciones-clave'

type KeySpec = components['schemas']['KeySpec']

function renderizar(specs: readonly KeySpec[] | null | undefined): string {
  return renderToStaticMarkup(createElement(EspecificacionesClave, { specs }))
}

describe('especificaciones clave de una tarjeta', () => {
  test('muestra etiqueta y valor con unidad en una lista de datos', () => {
    const html = renderizar([
      { field: 'socket', value: 'AM5' },
      { field: 'tdp_w', value: 105 },
      { field: 'integrated_graphics', value: 'Radeon' },
    ])

    expect(html).toContain('<dl')
    expect(html).toContain('aria-label="Especificaciones clave"')
    expect(html).toContain('<dt')
    expect(html).toContain('Socket')
    expect(html).toContain('AM5')
    expect(html).toContain('TDP')
    expect(html).toContain('105 W')
    expect(html).toContain('Gráficos')
    expect(html).toContain('Radeon')
  })

  test('omite datos vacíos y repetidos sin dejar filas en blanco', () => {
    const html = renderizar([
      { field: 'socket', value: '  ' },
      { field: 'tdp_w', value: 65 },
      { field: 'tdp_w', value: 95 },
      { field: 'integrated_graphics', value: [] },
      { field: 'memory_type', value: 'DDR5' },
    ])

    expect(html).toContain('TDP')
    expect(html).toContain('65 W')
    expect(html).toContain('Memoria')
    expect(html).toContain('DDR5')
    expect(html).not.toContain('Gráficos')
    expect(html).not.toContain('95 W')
    expect(html).not.toContain('Sin dato')
  })

  test('sin especificaciones no dibuja la lista ni un separador vacío', () => {
    expect(renderizar([])).toBe('')
    expect(renderizar(null)).toBe('')
    expect(renderizar(undefined)).toBe('')
  })
})
