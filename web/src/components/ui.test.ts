import { expect, test } from 'bun:test'
import {
  claseBotonInverso,
  claseBotonPrimario,
  claseBotonSecundario,
  claseEnlaceNav,
  claseFichaDetalle,
  claseInsignia,
} from './ui'

test('acción sobre superficie inversa usa tokens semánticos y objetivo de 44 px', () => {
  expect(claseBotonInverso).toContain('min-h-11')
  expect(claseBotonInverso).toContain('bg-inverse-primary')
  expect(claseBotonInverso).toContain('text-inverse-surface')
  expect(claseBotonInverso).toContain('focus-visible:outline-inverse-primary')
  expect(claseBotonInverso).not.toContain('brand-')
  expect(claseBotonInverso).not.toContain('[')
})

test('botones usan relleno compacto sin perder objetivo táctil de 44 px', () => {
  for (const clase of [claseBotonPrimario, claseBotonSecundario]) {
    expect(clase).toContain('min-h-11')
    expect(clase).toContain('px-gutter-md')
    expect(clase).not.toContain('px-gutter-lg')
  }
})

test('enlace de navegación conserva objetivo táctil de 44 por 44 px', () => {
  expect(claseEnlaceNav).toContain('min-h-11')
  expect(claseEnlaceNav).toContain('min-w-11')
  expect(claseEnlaceNav).toContain('px-gutter-sm')
  expect(claseEnlaceNav).not.toContain('[')
})

test('ficha usa columnas de tokens sin valores arbitrarios', () => {
  expect(claseFichaDetalle).toContain('lg:grid-cols-3')
  expect(claseFichaDetalle).not.toContain('[')
})

test('insignia compartida define estructura sin imponer color neutral', () => {
  expect(claseInsignia).toContain('border-outline-variant')
  expect(claseInsignia).not.toContain('bg-')
  expect(claseInsignia).not.toContain('text-on-')
})
