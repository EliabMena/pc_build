import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { components } from '../api/schema'
import type { FiltrosUrlCatalogo } from '../lib/catalog-filters'
import { TablaCatalogo } from './tabla-catalogo'

type ComponentSummary = components['schemas']['ComponentSummary']

const pieza: ComponentSummary = {
  id: 187,
  category: 'cpu',
  brand: 'AMD',
  name: 'AMD 2650',
  reference_price: 129.9,
  model_key: 'cpu_amd',
  key_specs: [{ field: 'socket', value: 'AM5' }],
  completeness: { present: 3, total: 5 },
}

const filtros: FiltrosUrlCatalogo = { categoria: 'cpu' }

function renderizar(piezas: readonly ComponentSummary[] = [pieza]): string {
  return renderToStaticMarkup(
    createElement(TablaCatalogo, {
      piezas,
      filtros,
      alOrdenar: () => {},
      alPrevisualizar: () => {},
      alAbrir: () => {},
      compatibles: false,
      veredictos: new Map(),
    }),
  )
}

describe('tabla del catálogo', () => {
  test('muestra la completitud que publica la API junto a cada pieza', () => {
    const html = renderizar()

    expect(html).toContain('AMD 2650')
    expect(html).toContain('3/5')
    expect(html).toContain('Completitud de datos: 3 de 5 campos requeridos presentes')
  })

  test('sin completitud de la API no inventa un conteo', () => {
    const html = renderizar([{ ...pieza, completeness: undefined }])

    expect(html).toContain('AMD 2650')
    expect(html).not.toContain('Completitud de datos')
    expect(html).not.toContain('0/0')
  })
})
