/**
 * Señales de compatibilidad en el montaje (spec 4.5).
 *
 * El montaje solo aplica lo que trae la pieza resuelta: escala por medidas
 * reales, contorno rojo para error y desplazamiento de la GPU que sobresale.
 * No evalúa reglas ni conoce el informe de la API.
 */
import { expect, test } from 'bun:test'
import * as THREE from 'three'
import type { PiezaEnVisor } from './configuracion'
import type { ModeloCargado } from './carga'
import { montarPiezas } from './montaje'

function contextoFalso(): CanvasRenderingContext2D {
  return new Proxy({}, {
    get: (_objetivo, propiedad) => propiedad === 'measureText'
      ? () => ({ width: 10 })
      : () => ({ addColorStop: () => {} }),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D
}

Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ width: 1, height: 1, getContext: () => contextoFalso() }) },
  configurable: true,
})

const { buildCase } = await import('./modelos/case.js')

function modeloGpu(): THREE.Object3D {
  const gpu = new THREE.Group()
  gpu.add(new THREE.Mesh(new THREE.BoxGeometry(30.4, 13.7, 6.1)))
  gpu.userData = { length_mm: 304 }
  return gpu
}

function gpu(mensaje: Partial<PiezaEnVisor> = {}): PiezaEnVisor {
  return {
    clave: 'gpu_nvidia',
    categoria: 'gpu',
    anclaje: { tipo: 'gpu' },
    componenteId: 7,
    ...mensaje,
  }
}

function cargado(pieza: PiezaEnVisor, modelo: THREE.Object3D): ModeloCargado {
  return { pieza, modelo }
}

test('la GPU usa su longitud real y el contorno rojo de error', () => {
  const modelo = modeloGpu()
  const grupo = new THREE.Group()
  montarPiezas(
    [
      cargado(
        gpu({ dimensiones: { gpuLengthMm: 380 }, resaltado: true }),
        modelo,
      ),
    ],
    grupo,
  )

  expect(modelo.scale.x).toBeCloseTo(380 / 304)
  expect(modelo.getObjectByName('resaltado_incompatible')).toBeDefined()
  expect(modelo.userData.visor_componente_id).toBe(7)
})

test('quitar el error elimina el contorno sin tocar la pieza', () => {
  const modelo = modeloGpu()
  const grupo = new THREE.Group()
  montarPiezas([cargado(gpu({ resaltado: true }), modelo)], grupo)
  expect(modelo.getObjectByName('resaltado_incompatible')).toBeDefined()

  montarPiezas([cargado(gpu({ resaltado: false }), modelo)], grupo)
  expect(modelo.getObjectByName('resaltado_incompatible')).toBeUndefined()
})

test('la GPU sobresale del frente del gabinete por el exceso exacto de la API', () => {
  for (const { gpuMm, excesoMm } of [
    { gpuMm: 304, excesoMm: 20 },
    { gpuMm: 380, excesoMm: 45 },
    { gpuMm: 450, excesoMm: 100 },
  ]) {
    const gabinete = buildCase()
    const modelo = modeloGpu()
    const grupo = new THREE.Group()
    montarPiezas(
      [
        cargado({ clave: 'case_midtower', categoria: 'case', anclaje: { tipo: 'gabinete' } }, gabinete),
        cargado(gpu({ dimensiones: { gpuLengthMm: gpuMm }, excesoGpuMm: excesoMm }), modelo),
      ],
      grupo,
    )

    grupo.updateMatrixWorld(true)
    const cajaGpu = new THREE.Box3().setFromObject(modelo)
    const frente = -12.8 + ((gabinete.userData as { max_gpu_mm: number }).max_gpu_mm / 10)
    expect(cajaGpu.max.x - frente).toBeCloseTo(excesoMm / 10, 5)
  }
})

test('sin exceso la GPU conserva su anclaje', () => {
  const modelo = modeloGpu()
  const grupo = new THREE.Group()
  montarPiezas([cargado(gpu({ excesoGpuMm: null }), modelo)], grupo)

  expect(modelo.position.x).toBeCloseTo(-2.6)
})
