import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { compile } from 'tailwindcss'

const stylesPath = resolve(import.meta.dir, 'styles.css')
const srcDir = dirname(stylesPath)

async function loadStylesheet(id: string, base: string) {
  const path =
    id === 'tailwindcss'
      ? resolve(import.meta.dir, '../node_modules/tailwindcss/index.css')
      : resolve(base, id)
  return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
}

describe('hoja de estilos', () => {
  it('limita el escaneo de Tailwind a src para que el build SSR no lea dist', async () => {
    const result = await compile(readFileSync(stylesPath, 'utf8'), {
      base: srcDir,
      from: stylesPath,
      loadStylesheet,
    })

    if (result.root === null || result.root === 'none') {
      throw new Error('Tailwind escanea desde la raíz del proyecto y no desde src')
    }

    expect(resolve(result.root.base, result.root.pattern)).toBe(srcDir)
  })
})
