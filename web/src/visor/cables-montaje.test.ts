/**
 * Cables del montaje (spec 4.4).
 *
 * Con los modelos reales del paquete y un canvas falso, comprueba que los
 * cables se generan desde los conectores montados: el perfil de la GPU sale de
 * sus conectores reales, cada unidad SATA aporta su cable y la ruta sigue a la
 * pieza si esta se mueve. Sin piezas que cablear no se inventa un grupo.
 */
import { afterAll, expect, test } from 'bun:test'
import * as THREE from 'three'
import type { Categoria } from '../lib/categories'
import { construirCablesMontaje } from './cables-montaje'
import type { ModeloCargado } from './carga'
import type { Anclaje, PiezaEnVisor } from './configuracion'
import { montarPiezas } from './montaje'
import type { ClaveModelo } from './registro'

/** Contexto 2D mínimo: cualquier método de dibujo no hace nada. */
function contextoFalso(): CanvasRenderingContext2D {
  const gradiente = { addColorStop: () => {} }
  return new Proxy(
    {},
    {
      get: (_destino, propiedad) => {
        if (
          propiedad === 'createLinearGradient' ||
          propiedad === 'createConicGradient' ||
          propiedad === 'createRadialGradient'
        ) {
          return () => gradiente
        }
        if (propiedad === 'measureText') {
          return () => ({ width: 10 })
        }
        return () => {}
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D
}

/** Canvas mínimo para las texturas procedurales del paquete de modelos. */
function lienzoFalso(): HTMLCanvasElement {
  return {
    width: 1,
    height: 1,
    getContext: () => contextoFalso(),
  } as unknown as HTMLCanvasElement
}

Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => lienzoFalso() },
  configurable: true,
})

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'document')
})

const { buildCase, buildPSU } = await import('./modelos/case.js')
const { buildMotherboard } = await import('./modelos/models.js')
const { buildGPU } = await import('./modelos/gpu.js')
const { buildSATA } = await import('./modelos/ssd.js')

function cargado(
  categoria: Categoria,
  clave: ClaveModelo,
  anclaje: Anclaje,
  modelo: THREE.Object3D,
): ModeloCargado {
  const pieza: PiezaEnVisor = { categoria, clave, anclaje }
  return { pieza, modelo }
}

function pcCompleta() {
  const cargados = [
    cargado('case', 'case_midtower', { tipo: 'gabinete' }, buildCase()),
    cargado('motherboard', 'mobo_asus', { tipo: 'placa' }, buildMotherboard('ASUS', 'AM5')),
    cargado('psu', 'psu_generic', { tipo: 'fuente' }, buildPSU()),
    cargado('gpu', 'gpu_nvidia', { tipo: 'gpu' }, buildGPU('NVIDIA')),
    cargado('storage', 'ssd_sata_25', { tipo: 'sata', indice: 0 }, buildSATA()),
  ]
  const grupo = new THREE.Group()
  montarPiezas(cargados, grupo)
  return { cargados, grupo }
}

test('la GPU y cada unidad SATA aportan su cable desde los conectores montados', () => {
  const { cargados } = pcCompleta()
  const cables = construirCablesMontaje(cargados)
  expect(cables).not.toBeNull()

  const gpu = cables?.getObjectByName('gpu_power_cables')
  expect(gpu).toBeDefined()
  expect(gpu?.userData.connectors).toEqual(['12VHPWR'])

  const sata = cables?.getObjectByName('sata_cables')
  expect(sata).toBeDefined()
  expect(sata?.children.length).toBeGreaterThan(0)
})

test('la ruta sigue la posición real de la GPU al moverla', () => {
  const { cargados, grupo } = pcCompleta()
  const gpu = cargados.find((entrada) => entrada.pieza.categoria === 'gpu')
  expect(gpu).toBeDefined()
  if (gpu === undefined) {
    throw new Error('sin GPU en la configuración de prueba')
  }

  const primero = construirCablesMontaje(cargados)
  const enchufeAntes = primero?.getObjectByName('gpu_plug_0')
  expect(enchufeAntes).toBeDefined()
  const antes = enchufeAntes?.getWorldPosition(new THREE.Vector3())

  gpu.modelo.position.x += 3
  grupo.updateMatrixWorld(true)
  const segundo = construirCablesMontaje(cargados)
  const despues = segundo?.getObjectByName('gpu_plug_0')?.getWorldPosition(new THREE.Vector3())

  expect(antes).toBeDefined()
  expect(despues).toBeDefined()
  expect((despues?.x ?? 0) - (antes?.x ?? 0)).toBeCloseTo(3, 4)
})

test('varias unidades SATA generan un cable por unidad y sin piezas no hay grupo', () => {
  const { cargados } = pcCompleta()
  const dos = [
    ...cargados,
    cargado('storage', 'ssd_sata_25', { tipo: 'sata', indice: 1 }, buildSATA()),
  ]
  const cables = construirCablesMontaje(dos)
  const gruposSata = cables?.children.filter((hijo) => hijo.name === 'sata_cables') ?? []
  expect(gruposSata.length).toBe(2)

  const soloGabinete = [cargado('case', 'case_midtower', { tipo: 'gabinete' }, buildCase())]
  expect(construirCablesMontaje(soloGabinete)).toBeNull()
})

test('sin fuente no se generan cables que no llegan a ningún lado', () => {
  const { cargados } = pcCompleta()
  const sinFuente = cargados.filter((entrada) => entrada.pieza.categoria !== 'psu')
  const cables = construirCablesMontaje(sinFuente)
  expect(cables?.getObjectByName('gpu_power_cables')).toBeUndefined()
  expect(cables?.getObjectByName('sata_cables')).toBeUndefined()
})
