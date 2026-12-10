/**
 * Señales de compatibilidad en el montaje (spec 4.5).
 *
 * El montaje solo aplica lo que trae la pieza resuelta: escala por medidas
 * reales, contorno rojo para error y desplazamiento de la GPU que sobresale.
 * No evalúa reglas ni conoce el informe de la API.
 */
import { afterAll, expect, test } from 'bun:test'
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

const documentoOriginal = Object.getOwnPropertyDescriptor(globalThis, 'document')

Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ width: 1, height: 1, getContext: () => contextoFalso() }) },
  configurable: true,
  writable: true,
})

afterAll(() => {
  if (documentoOriginal) {
    Object.defineProperty(globalThis, 'document', documentoOriginal)
  } else {
    Reflect.deleteProperty(globalThis, 'document')
  }
})

const { buildCase } = await import('./modelos/case.js')

function modeloGpu(): THREE.Object3D {
  const gpu = new THREE.Group()
  gpu.add(new THREE.Mesh(new THREE.BoxGeometry(30.4, 13.7, 6.1)))
  gpu.userData = { length_mm: 304 }
  return gpu
}

/** GPU con jerarquía interna transformada: mide vértices reales, no una caja global. */
function modeloGpuConJerarquia(): THREE.Object3D {
  const gpu = new THREE.Group()
  const soporte = new THREE.Group()
  soporte.position.set(1.5, -0.7, 0.4)
  soporte.rotation.set(Math.PI / 6, Math.PI / 4, 0.2)
  soporte.add(new THREE.Mesh(new THREE.BoxGeometry(30.4, 13.7, 6.1)))
  gpu.add(soporte)
  gpu.userData = { length_mm: 304 }
  return gpu
}

/**
 * Frente geométrico independiente: transforma cada vértice a mundo y luego al
 * espacio del grupo. No usa `Box3.setFromObject`, que alinea la caja al mundo.
 */
function frenteEnGrupo(objeto: THREE.Object3D, grupo: THREE.Group): number {
  objeto.updateWorldMatrix(true, true)
  const inversa = new THREE.Matrix4().copy(grupo.matrixWorld).invert()
  const punto = new THREE.Vector3()
  let max = Number.NEGATIVE_INFINITY
  objeto.traverse((hijo) => {
    const geometria = (hijo as THREE.Mesh).geometry
    const posicion = geometria?.getAttribute('position')
    if (posicion === undefined) return
    for (let indice = 0; indice < posicion.count; indice += 1) {
      punto.fromBufferAttribute(posicion, indice)
      punto.applyMatrix4(hijo.matrixWorld)
      punto.applyMatrix4(inversa)
      max = Math.max(max, punto.x)
    }
  })
  return max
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

test('un grupo girado mide el frente físico sin inflar la caja alineada al mundo', () => {
  const giros = [
    { nombre: '45° en Y', euler: new THREE.Euler(0, Math.PI / 4, 0) },
    { nombre: '45° en X', euler: new THREE.Euler(Math.PI / 4, 0, 0) },
    { nombre: '30° en Z', euler: new THREE.Euler(0, 0, Math.PI / 6) },
    { nombre: 'giro combinado', euler: new THREE.Euler(0.35, Math.PI / 4, -0.2) },
  ]
  for (const giro of giros) {
    for (const excesoMm of [20, 45, 100]) {
      const gabinete = buildCase()
      const modelo = modeloGpuConJerarquia()
      const grupo = new THREE.Group()
      grupo.position.set(3, -2, 1)
      grupo.scale.set(1.5, 1.5, 1.5)
      grupo.quaternion.setFromEuler(giro.euler)
      montarPiezas(
        [
          cargado({ clave: 'case_midtower', categoria: 'case', anclaje: { tipo: 'gabinete' } }, gabinete),
          cargado(gpu({ dimensiones: { gpuLengthMm: 440 }, excesoGpuMm: excesoMm }), modelo),
        ],
        grupo,
      )

      grupo.updateMatrixWorld(true)
      const frente = frenteEnGrupo(gabinete, grupo)
      const frenteGpu = frenteEnGrupo(modelo, grupo)
      // Cada giro y cada exceso deben dar exactamente el exceso de la API: el
      // valor no depende de la orientación del grupo ni de la caja mundial.
      expect(frenteGpu - frente).toBeCloseTo(excesoMm / 10, 5)
    }
  }
})

test('un giro del grupo no inventa exceso cuando la GPU no lo declara', () => {
  const gabinete = buildCase()
  const modelo = modeloGpuConJerarquia()
  const grupo = new THREE.Group()
  grupo.quaternion.setFromEuler(new THREE.Euler(0, Math.PI / 4, 0))
  montarPiezas(
    [
      cargado({ clave: 'case_midtower', categoria: 'case', anclaje: { tipo: 'gabinete' } }, gabinete),
      cargado(gpu({ excesoGpuMm: null }), modelo),
    ],
    grupo,
  )

  expect(modelo.position.x).toBeCloseTo(-2.6)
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
