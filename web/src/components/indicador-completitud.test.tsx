import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import { IndicadorCompletitud } from './indicador-completitud'

type Completeness = components['schemas']['Completeness']

function renderizar(completeness: Completeness | null | undefined): string {
  return renderToStaticMarkup(createElement(IndicadorCompletitud, { completeness }))
}

describe('indicador de completitud', () => {
  test('muestra N/M y un segmento cuadrado por campo requerido', () => {
    const html = renderizar({ present: 3, total: 5 })

    expect(html).toContain('3/5')
    expect(html).toContain('Completitud de datos: 3 de 5 campos requeridos presentes')
    expect(html.match(/size-1\.5/g)).toHaveLength(5)
    expect(html.match(/bg-accent/g)).toHaveLength(3)
  })

  test('los segmentos son decorativos y el texto accesible explica el conteo', () => {
    const html = renderizar({ present: 5, total: 5 })

    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('sr-only')
    expect(html).toContain('5/5')
  })

  test('sin conteo utilizable no dibuja nada', () => {
    expect(renderizar(undefined)).toBe('')
    expect(renderizar(null)).toBe('')
    expect(renderizar({ present: 0, total: 0 })).toBe('')
  })

  test('limita los valores al rango de segmentos sin inventar datos', () => {
    const html = renderizar({ present: 9, total: 5 })

    expect(html).toContain('5/5')
    expect(html.match(/bg-accent/g)).toHaveLength(5)
  })
})
