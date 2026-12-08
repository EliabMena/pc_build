import { describe, expect, test } from 'bun:test'
import {
  firmaPiezas,
  formatoAlmacenamiento,
  piezasEnVisor,
  type PiezaConfiguracion,
} from './configuracion'

function pc(extra: readonly PiezaConfiguracion[]): PiezaConfiguracion[] {
  return [
    { category: 'case', quantity: 1, model_key: 'case_midtower' },
    { category: 'motherboard', quantity: 1, model_key: 'mobo_asus' },
    { category: 'cpu', quantity: 1, model_key: 'cpu_amd' },
    { category: 'gpu', quantity: 1, model_key: 'gpu_nvidia' },
    { category: 'psu', quantity: 1, model_key: 'psu_generic' },
    ...extra,
  ]
}

describe('configuración a piezas del visor (4.3)', () => {
  test('sin piezas no se inventa gabinete ni ninguna otra pieza', () => {
    expect(piezasEnVisor([])).toEqual([])
  })

  test('el gabinete elegido se dibuja en su anclaje', () => {
    const piezas = piezasEnVisor([
      { category: 'case', quantity: 1, model_key: 'case_midtower' },
    ])

    expect(piezas).toHaveLength(1)
    expect(piezas[0]).toMatchObject({ clave: 'case_midtower', categoria: 'case' })
    expect(piezas[0]?.anclaje).toEqual({ tipo: 'gabinete' })
  })

  test('cada categoría elegida aparece una vez, sin huecos', () => {
    const piezas = piezasEnVisor(pc([]))
    const categorias = piezas.map((pieza) => pieza.categoria)

    for (const categoria of ['case', 'motherboard', 'cpu', 'gpu', 'psu'] as const) {
      expect(categorias).toContain(categoria)
    }
    expect(piezas).toHaveLength(5)
  })

  test('usa el model_key de la pieza y cae al genérico si no existe', () => {
    const piezas = piezasEnVisor([
      { category: 'motherboard', quantity: 1, model_key: 'mobo_gigabyte' },
      { category: 'gpu', quantity: 1, model_key: 'gpu_desconocida' },
      { category: 'cpu', quantity: 1, model_key: null },
    ])

    expect(piezas.find((pieza) => pieza.categoria === 'motherboard')?.clave).toBe(
      'mobo_gigabyte',
    )
    expect(piezas.find((pieza) => pieza.categoria === 'gpu')?.clave).toBe('gpu_generic')
    expect(piezas.find((pieza) => pieza.categoria === 'cpu')?.clave).toBe('cpu_generic')
  })

  test('dos módulos de RAM van a A2 y B2; cuatro ocupan todas', () => {
    const dos = piezasEnVisor([{ category: 'memory', quantity: 2, model_key: 'ram_rgb' }])
    expect(
      dos.filter((pieza) => pieza.anclaje.tipo === 'ram').map((pieza) => pieza.anclaje),
    ).toEqual([
      { tipo: 'ram', ranura: 1 },
      { tipo: 'ram', ranura: 3 },
    ])

    const cuatro = piezasEnVisor([
      { category: 'memory', quantity: 4, model_key: 'ram_norgb' },
    ])
    expect(
      cuatro
        .filter((pieza) => pieza.anclaje.tipo === 'ram')
        .map((pieza) => pieza.anclaje.tipo === 'ram' && pieza.anclaje.ranura),
    ).toEqual([1, 3, 0, 2])
  })

  test('más módulos que ranuras se limitan a las cuatro de la placa', () => {
    const piezas = piezasEnVisor([{ category: 'memory', quantity: 9, model_key: 'ram_rgb' }])

    expect(piezas.filter((pieza) => pieza.categoria === 'memory')).toHaveLength(4)
  })

  test('el tipo de cooler sale de su model_key', () => {
    const aire = piezasEnVisor([{ category: 'cooler', quantity: 1, model_key: 'cooler_air' }])
    const liquido = piezasEnVisor([
      { category: 'cooler', quantity: 1, model_key: 'cooler_liquid' },
    ])

    expect(aire.find((pieza) => pieza.categoria === 'cooler')?.clave).toBe('cooler_air')
    expect(liquido.find((pieza) => pieza.categoria === 'cooler')?.clave).toBe(
      'cooler_liquid',
    )
    expect(aire.find((pieza) => pieza.categoria === 'cooler')?.anclaje).toEqual({
      tipo: 'cpu',
    })
  })

  test('separa almacenamiento M.2 en la placa y SATA en la bandeja', () => {
    const piezas = piezasEnVisor([
      { category: 'storage', quantity: 2, model_key: 'ssd_m2_nvme' },
      { category: 'storage', quantity: 1, model_key: 'ssd_sata_25' },
    ])
    const almacenamiento = piezas.filter((pieza) => pieza.categoria === 'storage')

    expect(almacenamiento.map((pieza) => pieza.anclaje)).toEqual([
      { tipo: 'm2', indice: 0 },
      { tipo: 'm2', indice: 1 },
      { tipo: 'sata', indice: 0 },
    ])
  })

  test('clasifica por formato físico y no por interfaz', () => {
    expect(formatoAlmacenamiento('ssd_m2_nvme')).toBe('placa')
    expect(formatoAlmacenamiento('ssd_m2_sata')).toBe('placa')
    expect(formatoAlmacenamiento('ssd_msata')).toBe('placa')
    expect(formatoAlmacenamiento('ssd_sata_25')).toBe('bahia')
    expect(formatoAlmacenamiento('hdd_35')).toBe('bahia')
    expect(formatoAlmacenamiento('storage_generic')).toBe('bahia')
  })

  test('una PC completa de las ocho categorías no deja piezas fuera', () => {
    const piezas = piezasEnVisor([
      ...pc([]),
      { category: 'memory', quantity: 2, model_key: 'ram_rgb' },
      { category: 'cooler', quantity: 1, model_key: 'cooler_liquid' },
      { category: 'storage', quantity: 1, model_key: 'ssd_m2_nvme' },
      { category: 'storage', quantity: 1, model_key: 'ssd_sata_25' },
    ])
    const categorias = new Set(piezas.map((pieza) => pieza.categoria))
    const esperadas = [
      'case',
      'cooler',
      'cpu',
      'gpu',
      'memory',
      'motherboard',
      'psu',
      'storage',
    ] as const

    expect([...categorias].sort()).toEqual([...esperadas].sort())
    expect(piezas).toHaveLength(10)
    expect(piezas.every((pieza) => pieza.clave.length > 0)).toBe(true)
  })

  test('quitar una pieza la retira del visor', () => {
    const antes = piezasEnVisor(pc([{ category: 'cooler', quantity: 1, model_key: 'cooler_air' }]))
    const despues = piezasEnVisor(pc([]))
    const sinGabinete = piezasEnVisor(
      pc([]).filter((pieza) => pieza.category !== 'case'),
    )

    expect(antes.some((pieza) => pieza.categoria === 'cooler')).toBe(true)
    expect(despues.some((pieza) => pieza.categoria === 'cooler')).toBe(false)
    expect(sinGabinete.some((pieza) => pieza.categoria === 'case')).toBe(false)
    expect(firmaPiezas(antes)).not.toBe(firmaPiezas(despues))
  })

  test('la firma cambia con la cantidad de almacenamiento', () => {
    const uno = piezasEnVisor([
      { category: 'storage', quantity: 1, model_key: 'ssd_sata_25' },
    ])
    const dos = piezasEnVisor([
      { category: 'storage', quantity: 2, model_key: 'ssd_sata_25' },
    ])

    expect(firmaPiezas(uno)).not.toBe(firmaPiezas(dos))
  })
})
