import { expect, test } from 'bun:test'
import { claseBotonInverso, claseFichaDetalle } from './ui'

test('acción sobre superficie inversa usa tokens semánticos y objetivo de 44 px', () => {
  expect(claseBotonInverso).toContain('min-h-11')
  expect(claseBotonInverso).toContain('bg-inverse-primary')
  expect(claseBotonInverso).toContain('text-inverse-surface')
  expect(claseBotonInverso).toContain('focus-visible:outline-inverse-primary')
  expect(claseBotonInverso).not.toContain('brand-')
  expect(claseBotonInverso).not.toContain('[')
})

test('ficha usa columnas de tokens sin valores arbitrarios', () => {
  expect(claseFichaDetalle).toContain('lg:grid-cols-3')
  expect(claseFichaDetalle).not.toContain('[')
})
