import { describe, expect, it } from 'bun:test'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { compile } from 'tailwindcss'
import { build } from 'vite'

const stylesPath = resolve(import.meta.dir, 'styles.css')
const srcDir = dirname(stylesPath)
const webDir = resolve(import.meta.dir, '..')

async function loadStylesheet(id: string, base: string) {
  const path =
    id === 'tailwindcss'
      ? resolve(webDir, 'node_modules/tailwindcss/index.css')
      : resolve(base, id)
  return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
}

function hashDe(nombre: string) {
  const coincidencia = nombre.match(/-([\w-]+)\.css$/)
  if (!coincidencia) {
    throw new Error(`Nombre de CSS sin hash: ${nombre}`)
  }
  return coincidencia[1]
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

  it('genera el mismo CSS para SSR y cliente aunque exista dist en la raíz', async () => {
    const proyecto = mkdtempSync(join(webDir, 'tmp-css-'))
    try {
      mkdirSync(join(proyecto, 'src'))
      copyFileSync(stylesPath, join(proyecto, 'src/styles.css'))
      // Archivo real de la app: aporta las utilidades que debe generar Tailwind.
      copyFileSync(resolve(webDir, 'src/routes/__root.tsx'), join(proyecto, 'src/vista.tsx'))
      writeFileSync(join(proyecto, 'src/entry.ts'), "import './styles.css'\n")
      writeFileSync(
        join(proyecto, 'src/entry-ssr.ts'),
        "import url from './styles.css?url'\nexport default url\n",
      )

      const config = {
        configFile: false as const,
        root: proyecto,
        plugins: [tailwindcss()],
        logLevel: 'silent' as const,
      }

      await build({
        ...config,
        build: { outDir: 'dist/client', rollupOptions: { input: 'src/entry.ts' } },
      })
      const cssCliente = readdirSync(join(proyecto, 'dist/client/assets')).filter((archivo) =>
        archivo.endsWith('.css'),
      )
      expect(cssCliente).toHaveLength(1)
      const contenidoCliente = readFileSync(
        join(proyecto, 'dist/client/assets', cssCliente[0]),
        'utf8',
      )
      expect(contenidoCliente).toContain('.min-h-screen')
      expect(contenidoCliente).not.toContain('visible\\!')

      // Simula el JS ya compilado que el build SSR encontraba en la imagen Docker.
      writeFileSync(join(proyecto, 'dist/client/assets/three.core.js'), 'const visible=!0\n')

      await build({
        ...config,
        build: { ssr: 'src/entry-ssr.ts', outDir: 'dist/server' },
      })
      const jsServidor = readdirSync(join(proyecto, 'dist/server'))
        .filter((archivo) => archivo.endsWith('.js'))
        .map((archivo) => readFileSync(join(proyecto, 'dist/server', archivo), 'utf8'))
        .join('\n')
      const referencia = jsServidor.match(/styles-[\w-]+\.css/)
      if (!referencia) {
        throw new Error('El build SSR no referencia la hoja de estilos')
      }

      expect(hashDe(referencia[0])).toBe(hashDe(cssCliente[0]))
    } finally {
      rmSync(proyecto, { recursive: true, force: true })
    }
  }, 60000)
})
