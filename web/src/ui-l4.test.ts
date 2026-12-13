import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const fuente = (ruta: string) =>
  readFileSync(resolve(import.meta.dir, ruta), 'utf8').replace(/\s+/g, ' ')

const dashboard = fuente('routes/dashboard.tsx')
const fps = fuente('routes/fps.tsx')
const comparar = fuente('routes/comparar.tsx')
const estilos = fuente('styles.css')
const panelFps = fuente('components/fps-panel.tsx')
const comparacion = fuente('components/value-comparison.tsx')

test('las tres pantallas de consulta comparten cabecera compacta', () => {
  for (const pantalla of [dashboard, fps, comparar]) {
    expect(pantalla).toMatch(/<PageHeader[\s\S]*?compacta/)
  }
})

test('las secciones de las tres pantallas usan el mismo título', () => {
  expect(comparar).not.toContain('text-headline-md')
  expect(comparar).toContain('id="tabla-comparativa" className="text-title-md text-on-surface"')
  expect(dashboard).toContain('text-title-md text-on-surface')
  expect(fps).toContain('text-title-md text-on-surface')
})

test('el dashboard conserva el riel de resumen y sus métricas', () => {
  expect(dashboard).toContain('lg:grid-cols-[15rem_minmax(0,1fr)]')
  expect(dashboard).toContain('lg:row-span-4 lg:border-r')
  expect(dashboard).toContain('lg:grid-cols-1')
  expect(dashboard).toContain('id="resumen-dashboard"')
  expect(dashboard).not.toContain('comparar-grilla')
  expect(dashboard).not.toContain('panel-fps-grilla')
})

test('las notas de las tres pantallas comparten encabezado', () => {
  expect(dashboard).toContain(
    'id="notas" className="text-label-sm text-on-surface-variant uppercase"',
  )
  expect(panelFps).toContain(
    'id="notas-fps" className="text-label-sm text-on-surface-variant uppercase"',
  )
  expect(comparacion).toContain(
    'id="notas-valor" className="mb-gutter-xs text-label-sm text-on-surface-variant uppercase"',
  )
})

test('el input de FPS mantiene borde de 1 px y el foco global un contorno de 2 px', () => {
  expect(fps).toContain(
    'rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm',
  )
  expect(estilos).toMatch(/:focus-visible\s*{[^}]*outline:\s*2px solid var\(--primary\)/)
  expect(estilos).toMatch(/:focus-visible\s*{[^}]*outline-offset:\s*2px/)
})
