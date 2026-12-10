import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MODELOS_3D, cargarModelo, esClaveModelo, resolverClave } from './registro'
import type { Categoria } from '../lib/categories'

const descriptorDocumento = Object.getOwnPropertyDescriptor(globalThis, 'document')

/** Canvas falso suficiente para construir las texturas procedurales. */
function instalarDocumentoFalso() {
  const contexto = new Proxy(
    {} as Record<PropertyKey, unknown>,
    {
      get: (destino, propiedad) => {
        const valor = destino[propiedad]
        if (valor !== undefined) {
          return valor
        }
        if (typeof propiedad === 'string' && (propiedad.startsWith('create') || propiedad === 'getImageData')) {
          return () => ({ addColorStop() {}, data: new Uint8ClampedArray(4), width: 1, height: 1 })
        }
        return () => {}
      },
      set: (destino, propiedad, valor) => {
        destino[propiedad] = valor
        return true
      },
    },
  )
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      createElement: () => ({ width: 0, height: 0, getContext: () => contexto }),
    } as unknown as Document,
  })
}

beforeAll(instalarDocumentoFalso)

afterAll(() => {
  if (descriptorDocumento) {
    Object.defineProperty(globalThis, 'document', descriptorDocumento)
  } else {
    Reflect.deleteProperty(globalThis, 'document')
  }
})

test('el registro publica las 29 claves del paquete sin duplicados', () => {
  const claves = MODELOS_3D.map((modelo) => modelo.clave)
  expect(claves).toHaveLength(29)
  expect(new Set(claves).size).toBe(29)
  expect(claves).toContain('case_midtower')
  expect(claves).toContain('ssd_m2_sata')
})

test('esClaveModelo distingue claves del paquete de valores ajenos', () => {
  expect(esClaveModelo('gpu_nvidia')).toBe(true)
  expect(esClaveModelo('no_existe')).toBe(false)
})

test('resolverClave conserva la clave válida de la pieza', () => {
  expect(resolverClave('gpu_amd', 'gpu')).toBe('gpu_amd')
  expect(resolverClave('mobo_nzxt', 'motherboard')).toBe('mobo_nzxt')
})

test('resolverClave cae al genérico de la categoría si falta la clave o no existe', () => {
  expect(resolverClave('no_existe', 'gpu')).toBe('gpu_generic')
  expect(resolverClave(null, 'storage')).toBe('storage_generic')
  expect(resolverClave(undefined, 'case')).toBe('case_midtower')
  expect(resolverClave('', 'psu')).toBe('psu_generic')
})

test('cada categoría del catálogo tiene un modelo genérico registrado', () => {
  const categorias: Categoria[] = [
    'cpu',
    'motherboard',
    'memory',
    'gpu',
    'case',
    'psu',
    'cooler',
    'storage',
  ]
  for (const categoria of categorias) {
    expect(esClaveModelo(resolverClave(null, categoria))).toBe(true)
  }
})

test(
  'cada clave construye el modelo con su model_key exacto',
  async () => {
    for (const modelo of MODELOS_3D) {
      const objeto = await cargarModelo(modelo.clave)
      expect(objeto.userData.model_key).toBe(modelo.clave)
    }
  },
  60000,
)
