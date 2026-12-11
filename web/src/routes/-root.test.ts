import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const fuente = readFileSync(resolve(import.meta.dir, '__root.tsx'), 'utf8').replace(/\s+/g, ' ')

test('el enlace de salto conserva objetivo táctil de 44 px y texto en español', () => {
  expect(fuente).toContain('Saltar al contenido')
  expect(fuente).toMatch(/href="#contenido"/)
  expect(fuente).toContain('focus:inline-flex')
  expect(fuente).toContain('focus:items-center')
  expect(fuente).toContain('focus:min-h-11')
  expect(fuente).not.toContain('focus:min-h-[')
})
