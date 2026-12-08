import { expect, test } from 'bun:test'
import { puedeMostrar3d } from './soporte'

/** Simula (o quita) el entorno de navegador para la detección. */
function entornoNavegador(documento: Document | undefined) {
  if (documento === undefined) {
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
    return
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: documento })
}

test('sin navegador no hay soporte 3D', () => {
  entornoNavegador(undefined)
  expect(puedeMostrar3d()).toBe(false)
})

test('con un contexto WebGL disponible el soporte 3D es verdadero', () => {
  entornoNavegador({
    createElement: () => ({ getContext: () => ({}) }),
  } as unknown as Document)
  expect(puedeMostrar3d()).toBe(true)
  entornoNavegador(undefined)
})

test('si crear el lienzo falla, cae a la vista 2D', () => {
  entornoNavegador({
    createElement: () => {
      throw new Error('sin lienzo')
    },
  } as unknown as Document)
  expect(puedeMostrar3d()).toBe(false)
  entornoNavegador(undefined)
})
