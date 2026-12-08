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
const { buildHDD35 } = await import('./modelos/M13_hdd_35/hdd_35.js')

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

/** Pares de cajas que se solapan; vacío si todas están separadas. */
function solapamientos(cajas: readonly THREE.Box3[]): string[] {
  const pares: string[] = []
  for (let i = 0; i < cajas.length; i += 1) {
    for (let j = i + 1; j < cajas.length; j += 1) {
      if (cajas[i]!.intersectsBox(cajas[j]!)) {
        pares.push(`${i}-${j}`)
      }
    }
  }
  return pares
}

/** Unidad SATA real en el anclaje indicado. */
function unidadSata(
  indice: number,
  clave: ClaveModelo,
  construir: () => THREE.Object3D,
): ModeloCargado {
  return cargado('storage', clave, { tipo: 'sata', indice }, construir())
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

  test('mezcla reales de 2.5" y 3.5" se separan sin solaparse dentro de la cubierta', () => {
    const gabinete = buildCase()
    const techo = gabinete.getObjectByName('shroud_top') as THREE.Object3D
    const satas = [
      unidadSata(0, 'hdd_35', buildHDD35),
      unidadSata(1, 'ssd_sata_25', buildSATA),
      unidadSata(2, 'hdd_35', buildHDD35),
      unidadSata(3, 'ssd_sata_25', buildSATA),
    ]
    const grupo = new THREE.Group()
    const resultado = montarPiezas(
      [cargado('case', 'case_midtower', { tipo: 'gabinete' }, gabinete), ...satas],
      grupo,
    )

    expect(resultado.bahias).toEqual({ total: 4, colocadas: 4, sinColocar: 0 })
    const cajaTecho = cajaEnGrupo(techo, grupo)
    const cajas = satas.map((sata) => cajaEnGrupo(sata.modelo, grupo))
    expect(solapamientos(cajas)).toEqual([])
    for (const caja of cajas) {
      expect(caja.min.y).toBeCloseTo(cajaTecho.max.y, 6)
      expect(caja.min.x).toBeGreaterThanOrEqual(cajaTecho.min.x - 1e-6)
      expect(caja.max.x).toBeLessThanOrEqual(cajaTecho.max.x + 1e-6)
      expect(caja.min.z).toBeGreaterThanOrEqual(cajaTecho.min.z - 1e-6)
      expect(caja.max.z).toBeLessThanOrEqual(cajaTecho.max.z + 1e-6)
    }
  })

  test('ocho HDD 3.5" no caben en la cubierta: se colocan dos y ninguna se solapa', () => {
    const gabinete = buildCase()
    const satas = Array.from({ length: 8 }, (_, indice) =>
      unidadSata(indice, 'hdd_35', buildHDD35),
    )
    const grupo = new THREE.Group()
    const resultado = montarPiezas(
      [cargado('case', 'case_midtower', { tipo: 'gabinete' }, gabinete), ...satas],
      grupo,
    )

    // La huella real del HDD con sus rieles solo deja dos unidades en la
    // cubierta; el resto no se dibuja superpuesto.
    expect(resultado.bahias).toEqual({ total: 8, colocadas: 2, sinColocar: 6 })
    const colocadas = satas.filter((sata) => sata.modelo.parent === grupo)
    expect(colocadas).toHaveLength(2)
    expect(solapamientos(colocadas.map((sata) => cajaEnGrupo(sata.modelo, grupo)))).toEqual([])
  })

  test('las unidades de 2.5" llenan la cubierta sin solaparse hasta el límite geométrico', () => {
    const gabinete = buildCase()
    const nueve = Array.from({ length: 9 }, (_, indice) =>
      unidadSata(indice, 'ssd_sata_25', buildSATA),
    )
    const grupo = new THREE.Group()
    const resultado = montarPiezas(
      [cargado('case', 'case_midtower', { tipo: 'gabinete' }, gabinete), ...nueve],
      grupo,
    )

    expect(resultado.bahias).toEqual({ total: 9, colocadas: 9, sinColocar: 0 })
    expect(
      solapamientos(nueve.map((sata) => cajaEnGrupo(sata.modelo, grupo))),
    ).toEqual([])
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
