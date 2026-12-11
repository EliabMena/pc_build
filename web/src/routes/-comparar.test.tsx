import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { claseBotonPrimario, claseEnlaceSecundario } from '../components/ui'

const fuente = readFileSync(resolve(import.meta.dir, 'comparar.tsx'), 'utf8').replace(
  /\s+/g,
  ' ',
)

test('un solo acceso destacado al armador; los demás son enlaces compactos', () => {
  expect((fuente.match(/to="\/armador"/g) ?? []).length).toBe(3)
  expect(
    (fuente.match(/to="\/armador" className=\{claseBotonPrimario\}/g) ?? []).length,
  ).toBe(1)
  expect(
    (fuente.match(/to="\/armador" className=\{claseEnlaceSecundario\}/g) ?? []).length,
  ).toBe(2)
  expect(fuente).not.toMatch(/to="\/armador" className=\{claseBotonSecundario\}/)
  expect(fuente).toContain('Crear configuración')
  expect(fuente).toContain('Abrir armador')
  expect(fuente).toContain('Agregar otra configuración')
})

test('el enlace compacto conserva objetivo táctil y no depende solo del color', () => {
  expect(claseEnlaceSecundario).toContain('min-h-11')
  expect(claseEnlaceSecundario).toContain('underline')
  expect(claseBotonPrimario).toContain('bg-primary')
})
