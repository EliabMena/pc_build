/** Fila de espacio del armador (ui/l3). */
import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FilaEspacio } from './fila-espacio'
import type { PiezaElegida } from '../lib/mi-configuracion'

const PIEZA: PiezaElegida = {
  id: 7,
  category: 'memory',
  brand: 'Corsair',
  name: 'Vengeance DDR5 32 GB',
  reference_price: 129.5,
  quantity: 2,
  model_key: 'ram_ddr5',
}

function fila(extra: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(FilaEspacio, {
      indice: 3,
      categoria: 'Memoria RAM',
      alAbrir: () => {},
      ...extra,
    }),
  )
}

test('la fila elegida abre el modal, muestra precio mono y quitar como enlace', () => {
  const html = fila({
    pieza: PIEZA,
    severidad: 'advertencia',
    alQuitar: () => {},
    alCambiarCantidad: () => {},
  })

  expect(html).toContain('03')
  expect(html).toContain('Memoria RAM')
  expect(html).toContain('Vengeance DDR5 32 GB')
  expect(html).toContain('$129.50')
  expect(html).toContain('title="Advertencia"')
  expect(html).toContain('aria-label="Advertencia"')
  expect(html).toContain('Quitar Vengeance DDR5 32 GB')
  expect(html).toContain('font-mono')
})

test('la fila vacía ofrece Elegir + sin inventar precio', () => {
  const html = fila()

  expect(html).toContain('Elegir +')
  expect(html).not.toContain('Sin precio')
  expect(html).not.toContain('Quitar')
})

test('un precio ausente se lee Sin precio en gris', () => {
  const html = fila({ pieza: { ...PIEZA, reference_price: null } })

  expect(html).toContain('Sin precio')
  expect(html).toContain('text-on-surface-variant')
})

test('la RAM ajusta su cantidad en línea con menos y más', () => {
  const html = fila({ pieza: PIEZA, alCambiarCantidad: () => {} })

  expect(html).toContain('aria-label="Quitar una unidad de Vengeance DDR5 32 GB"')
  expect(html).toContain('aria-label="Agregar una unidad de Vengeance DDR5 32 GB"')
  expect(html).toContain('>2<')
})

test('el estado nunca depende solo del color: el ícono lleva nombre accesible', () => {
  const html = fila({ pieza: PIEZA, severidad: 'no_verificable' })

  expect(html).toContain('role="img"')
  expect(html).toContain('aria-label="No verificable"')
  expect(html).toContain('title="No verificable"')
})
