/**
 * Regresión geométrica del montaje (spec 4.3).
 *
 * Usa los modelos reales del paquete con un canvas falso: no hay WebGL ni DOM
 * en las pruebas, pero sí las cajas reales de gabinete, placa, CPU, cooler y
 * almacenamiento. Comprueba dos cosas que el código anterior no distinguía:
 *
 * - La unidad de 2.5"/3.5" apoya en el techo de la cubierta de la fuente, no
 *   se hunde debajo.
 * - El cooler comparte anclaje con el CPU a propósito, pero su base apoya en
 *   la tapa real y no la atraviesa, incluso con el CPU genérico.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import type { Categoria } from '../lib/categories'
import type { Anclaje, PiezaEnVisor } from './configuracion'
import type { ModeloCargado } from './carga'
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

const { buildCase } = await import('./modelos/case.js')
const { buildMotherboard, buildCPU } = await import('./modelos/models.js')
const { buildMotherboardGeneric } = await import('./modelos/M1_mobo_generic/mobo_generic.js')
const { buildCPUGeneric } = await import('./modelos/M2_cpu_generic/cpu_generic.js')
const { buildCooler } = await import('./modelos/cooler.js')
const { buildCoolerGeneric } = await import('./modelos/M5_cooler_generic/cooler_generic.js')
const { buildSATA } = await import('./modelos/ssd.js')

function pieza(categoria: Categoria, clave: ClaveModelo, anclaje: Anclaje): PiezaEnVisor {
  return { categoria, clave, anclaje }
}

function cargado(
  categoria: Categoria,
  clave: ClaveModelo,
  anclaje: Anclaje,
  modelo: THREE.Object3D,
): ModeloCargado {
  return { pieza: pieza(categoria, clave, anclaje), modelo }
}

/** Caja de un objeto en el espacio del grupo de montaje. */
function cajaEnGrupo(objeto: THREE.Object3D, grupo: THREE.Group): THREE.Box3 {
  grupo.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(objeto)
}

describe('montaje geométrico (4.3)', () => {
  test('las unidades SATA apoyan en el techo real de la cubierta, nunca debajo', () => {
    const gabinete = buildCase()
    const techo = gabinete.getObjectByName('shroud_top')
    expect(techo).toBeDefined()

    const satas = [0, 1, 2, 3].map((indice) =>
      cargado('storage', 'ssd_sata_25', { tipo: 'sata', indice }, buildSATA()),
    )
    const grupo = new THREE.Group()
    montarPiezas(
      [
        cargado('case', 'case_midtower', { tipo: 'gabinete' }, gabinete),
        ...satas,
      ],
      grupo,
    )

    const cajaTecho = cajaEnGrupo(techo as THREE.Object3D, grupo)
    for (const { modelo } of satas) {
      const caja = cajaEnGrupo(modelo, grupo)
      // Contacto previsto: la cara inferior toca el techo, sin penetrarlo.
      expect(caja.min.y).toBeCloseTo(cajaTecho.max.y, 6)
      expect(caja.min.y).toBeGreaterThanOrEqual(cajaTecho.max.y - 1e-6)
      // La unidad cabe dentro de la huella de la cubierta.
      expect(caja.min.x).toBeGreaterThanOrEqual(cajaTecho.min.x - 1e-6)
      expect(caja.max.x).toBeLessThanOrEqual(cajaTecho.max.x + 1e-6)
      expect(caja.min.z).toBeGreaterThanOrEqual(cajaTecho.min.z - 1e-6)
      expect(caja.max.z).toBeLessThanOrEqual(cajaTecho.max.z + 1e-6)
    }
  })

  test.each([
    ['cpu_amd', () => buildCPU('AMD')],
    ['cpu_intel', () => buildCPU('Intel')],
    ['cpu_generic', () => buildCPUGeneric('AM5')],
  ] as const)('el cooler apoya en la tapa real del %s sin hundirse', (claveCpu, construirCpu) => {
    for (const [claveCooler, construirCooler] of [
      ['cooler_air', () => buildCooler('AIR')],
      ['cooler_generic', () => buildCoolerGeneric()],
      ['cooler_liquid', () => buildCooler('LIQUID')],
    ] as const) {
      const placa = buildMotherboard('ASUS', 'AM5')
      const cpu = construirCpu()
      const cooler = construirCooler()
      const grupo = new THREE.Group()
      montarPiezas(
        [
          cargado('motherboard', 'mobo_asus', { tipo: 'placa' }, placa),
          cargado('cpu', claveCpu, { tipo: 'cpu' }, cpu),
          cargado('cooler', claveCooler, { tipo: 'cpu' }, cooler),
        ],
        grupo,
      )

      const cajaCpu = cajaEnGrupo(cpu, grupo)
      const cajaCooler = cajaEnGrupo(cooler, grupo)
      expect(cajaCooler.min.z).toBeGreaterThanOrEqual(cajaCpu.max.z - 1e-6)
      expect(cajaCooler.min.z).toBeCloseTo(cajaCpu.max.z, 6)
    }
  })

  test('sin anclaje de placa, el respaldo mantiene el contacto CPU-cooler', () => {
    const placa = buildMotherboardGeneric('AM5', 'ATX')
    const cpu = buildCPUGeneric('AM5')
    const cooler = buildCoolerGeneric()
    const grupo = new THREE.Group()
    montarPiezas(
      [
        cargado('motherboard', 'mobo_generic', { tipo: 'placa' }, placa),
        cargado('cpu', 'cpu_generic', { tipo: 'cpu' }, cpu),
        cargado('cooler', 'cooler_generic', { tipo: 'cpu' }, cooler),
      ],
      grupo,
    )

    const cajaCpu = cajaEnGrupo(cpu, grupo)
    const cajaCooler = cajaEnGrupo(cooler, grupo)
    expect(cajaCooler.min.z).toBeGreaterThanOrEqual(cajaCpu.max.z - 1e-6)
    expect(cajaCooler.min.z).toBeCloseTo(cajaCpu.max.z, 6)
  })
})
