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

test('la GPU sobresale del frente físico del gabinete por el exceso exacto de la API', () => {
  // Longitud real por encima del máximo del gabinete (420 mm), como la manda
  // el validador: la diferencia es la holgura negativa.
  for (const { gpuMm, excesoMm } of [
    { gpuMm: 440, excesoMm: 20 },
    { gpuMm: 465, excesoMm: 45 },
    { gpuMm: 520, excesoMm: 100 },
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
    const inversa = new THREE.Matrix4().copy(grupo.matrixWorld).invert()
    const enGrupo = (objeto: THREE.Object3D) =>
      new THREE.Box3().setFromObject(objeto).applyMatrix4(inversa)
    const frente = enGrupo(gabinete).max.x
    // El frente medido es la malla frontal real del paquete, no el límite
    // nominal de `max_gpu_mm` (que reserva espacio para los ventiladores).
    const mallaFrontal = gabinete.getObjectByName('front_tri_mesh')
    expect(mallaFrontal).toBeDefined()
    expect(new THREE.Vector3().setFromMatrixPosition(mallaFrontal!.matrixWorld).x).toBeCloseTo(frente, 1)
    expect(enGrupo(modelo).max.x - frente).toBeCloseTo(excesoMm / 10, 5)
  }
})

test('un grupo transformado mide el frente en su propio espacio', () => {
  const gabinete = buildCase()
  const modelo = modeloGpu()
  const grupo = new THREE.Group()
  grupo.position.set(3, -2, 1)
  grupo.scale.set(2, 2, 2)
  montarPiezas(
    [
      cargado({ clave: 'case_midtower', categoria: 'case', anclaje: { tipo: 'gabinete' } }, gabinete),
      cargado(gpu({ dimensiones: { gpuLengthMm: 440 }, excesoGpuMm: 20 }), modelo),
    ],
    grupo,
  )

  grupo.updateMatrixWorld(true)
  const inversa = new THREE.Matrix4().copy(grupo.matrixWorld).invert()
  const enGrupo = (objeto: THREE.Object3D) =>
    new THREE.Box3().setFromObject(objeto).applyMatrix4(inversa)
  expect(enGrupo(modelo).max.x - enGrupo(gabinete).max.x).toBeCloseTo(2, 5)
})

test('sin gabinete no se inventa el frente: la GPU conserva su anclaje', () => {
  const modelo = modeloGpu()
  const grupo = new THREE.Group()
  montarPiezas([cargado(gpu({ excesoGpuMm: 25 }), modelo)], grupo)

  expect(modelo.position.x).toBeCloseTo(-2.6)
})

test('sin exceso la GPU conserva su anclaje', () => {
  const modelo = modeloGpu()
  const grupo = new THREE.Group()
  montarPiezas([cargado(gpu({ excesoGpuMm: null }), modelo)], grupo)

  expect(modelo.position.x).toBeCloseTo(-2.6)
})
