import { describe, expect, test } from 'bun:test'
import {
  MAX_MODULOS_RAM,
  RANURAS_RAM,
  RANURA_RAM,
  avisoRepresentacion,
  avisosVisor,
  firmaPiezas,
  formatoAlmacenamiento,
  identificadorPieza,
  modulosDeVistaPrevia,
  nombreAnclaRam,
  piezasConModulos,
  piezasEnVisor,
  resolverVisor,
  type PiezaConfiguracion,
  type PiezaEnVisor,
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

  test('un kit de dos módulos dibuja dos módulos en A2 y B2', () => {
    const piezas = piezasEnVisor([
      { category: 'memory', quantity: 1, modules: 2, model_key: 'ram_rgb' },
    ])

    expect(
      piezas
        .filter((pieza) => pieza.anclaje.tipo === 'ram')
        .map((pieza) => pieza.anclaje.tipo === 'ram' && pieza.anclaje.ranura),
    ).toEqual([1, 3])
    expect(
      avisosVisor([{ category: 'memory', quantity: 1, modules: 2 }]),
    ).toEqual([])
  })

  test('dos kits de dos módulos llenan las cuatro ranuras y no avisan', () => {
    const piezas = resolverVisor([
      { category: 'memory', quantity: 2, modules: 4, model_key: 'ram_rgb' },
    ])

    expect(
      piezas.piezas
        .filter((pieza) => pieza.anclaje.tipo === 'ram')
        .map((pieza) => pieza.anclaje.tipo === 'ram' && pieza.anclaje.ranura),
    ).toEqual([1, 3, 0, 2])
    expect(piezas.avisos).toEqual([])
  })

  test('más de cuatro módulos dibuja los cuatro anclajes y avisa', () => {
    const { piezas, avisos } = resolverVisor([
      { category: 'memory', quantity: 3, modules: 6, model_key: 'ram_rgb' },
    ])

    expect(piezas.filter((pieza) => pieza.categoria === 'memory')).toHaveLength(
      MAX_MODULOS_RAM,
    )
    expect(avisos).toEqual([
      { tipo: 'ram-representacion-incompleta', modulos: 6 },
    ])
  })

  test('sin módulos declarados no dibuja RAM ni inventa cantidad', () => {
    const { piezas, avisos } = resolverVisor([
      { category: 'memory', quantity: 2, modules: null, model_key: 'ram_rgb' },
    ])

    expect(piezas.some((pieza) => pieza.categoria === 'memory')).toBe(false)
    expect(avisos).toEqual([{ tipo: 'ram-sin-datos' }])
  })

  test('la cantidad de kits sola no se convierte en módulos', () => {
    const { piezas, avisos } = resolverVisor([
      { category: 'memory', quantity: 2, model_key: 'ram_rgb' },
    ])

    expect(piezas.some((pieza) => pieza.categoria === 'memory')).toBe(false)
    expect(avisos).toEqual([{ tipo: 'ram-sin-datos' }])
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

  test('M.2 y mSATA comparten las ranuras de placa sin repetir índice', () => {
    const piezas = piezasEnVisor([
      { category: 'storage', quantity: 1, model_key: 'ssd_m2_nvme' },
      { category: 'storage', quantity: 1, model_key: 'ssd_msata' },
      { category: 'storage', quantity: 2, model_key: 'ssd_m2_sata' },
    ])
    const indices = piezas
      .filter((pieza) => pieza.anclaje.tipo === 'm2')
      .map((pieza) => (pieza.anclaje.tipo === 'm2' ? pieza.anclaje.indice : -1))

    expect(indices).toEqual([0, 1, 2, 3])
    expect(new Set(indices).size).toBe(4)
  })

  test('el aviso de unidades incompletas cuenta N de M sin afirmar compatibilidad', () => {
    expect(
      avisoRepresentacion('unidades SATA', { total: 8, colocadas: 2 }),
    ).toBe('Se dibujan 2 de 8 unidades SATA. La representación está incompleta.')
    expect(
      avisoRepresentacion('tarjetas M.2/mSATA', { total: 6, colocadas: 4 }),
    ).toBe('Se dibujan 4 de 6 tarjetas M.2/mSATA. La representación está incompleta.')
    expect(
      avisoRepresentacion('tarjetas M.2/mSATA', { total: 4, colocadas: 4 }),
    ).toBeNull()
    expect(
      avisoRepresentacion('tarjetas M.2/mSATA', { total: 0, colocadas: 0 }),
    ).toBeNull()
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
      { category: 'memory', quantity: 1, modules: 2, model_key: 'ram_rgb' },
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

  test('extrae los módulos totales de la vista previa y los aplica al visor', () => {
    const componentes = [
      {
        category: 'memory' as const,
        component: { id: 12 },
        quantity: 2,
        modules: 4,
      },
      {
        category: 'cpu' as const,
        component: { id: 7 },
        quantity: 1,
        modules: null,
      },
    ]
    const modulos = modulosDeVistaPrevia(componentes)
    const cargadas = piezasConModulos(
      [
        { id: 12, category: 'memory', quantity: 2, model_key: 'ram_rgb' },
        { id: 7, category: 'cpu', quantity: 1, model_key: 'cpu_amd' },
      ],
      modulos,
    )

    expect(modulos.get('memory:12')).toBe(4)
    expect(cargadas[0]?.modules).toBe(4)
    expect(cargadas[1]?.modules).toBeNull()
    expect(
      piezasEnVisor(cargadas).filter((pieza) => pieza.categoria === 'memory'),
    ).toHaveLength(4)
  })

  test('una pieza sin correspondencia en la vista previa queda sin módulos', () => {
    const cargadas = piezasConModulos(
      [{ id: 99, category: 'memory', quantity: 1, model_key: 'ram_rgb' }],
      modulosDeVistaPrevia([]),
    )

    expect(cargadas[0]?.modules).toBeNull()
    expect(resolverVisor(cargadas).avisos).toEqual([{ tipo: 'ram-sin-datos' }])
  })

  test('la firma cambia cuando la vista previa aporta los módulos de RAM', () => {
    const piezas: PiezaConfiguracion[] = [
      { id: 12, category: 'memory', quantity: 1, model_key: 'ram_rgb' },
    ]
    const antes = resolverVisor(piezasConModulos(piezas, modulosDeVistaPrevia([])))
    const vistaPrevia = [{ category: 'memory' as const, component: { id: 12 }, modules: 2 }]
    const despues = resolverVisor(piezasConModulos(piezas, modulosDeVistaPrevia(vistaPrevia)))
    const repetida = resolverVisor(piezasConModulos(piezas, modulosDeVistaPrevia(vistaPrevia)))

    expect(firmaPiezas(antes.piezas)).not.toBe(firmaPiezas(despues.piezas))
    expect(firmaPiezas(despues.piezas)).toContain('ram/1')
    expect(firmaPiezas(despues.piezas)).toContain('ram/3')
    // Repetir la misma lista produce la misma firma: no hay remontajes inútiles.
    expect(firmaPiezas(repetida.piezas)).toBe(firmaPiezas(despues.piezas))
  })

  test('la firma distingue la ranura de RAM y el tipo de anclaje', () => {
    const enRanura = (ranura: number): PiezaEnVisor[] => [
      { clave: 'ram_rgb', categoria: 'memory', anclaje: { tipo: 'ram', ranura } },
    ]

    expect(firmaPiezas(enRanura(1))).not.toBe(firmaPiezas(enRanura(3)))
    expect(firmaPiezas([{ clave: 'ram_rgb', categoria: 'memory', anclaje: { tipo: 'ram', ranura: 1 } }])).not.toBe(
      firmaPiezas([{ clave: 'ram_rgb', categoria: 'memory', anclaje: { tipo: 'm2', indice: 1 } }]),
    )
  })

  test('la identidad distingue el producto aunque compartan modelo y anclaje', () => {
    const base: PiezaEnVisor = {
      clave: 'gpu_nvidia',
      categoria: 'gpu',
      anclaje: { tipo: 'gpu' },
    }
    const primera: PiezaEnVisor = { ...base, componenteId: 7 }
    const segunda: PiezaEnVisor = { ...base, componenteId: 8 }

    expect(identificadorPieza(primera)).not.toBe(identificadorPieza(segunda))
    expect(firmaPiezas([primera])).not.toBe(firmaPiezas([segunda]))
    expect(identificadorPieza(base)).toContain('sin-id')
  })

  test('los datos de presentación cambian la firma sin cambiar la identidad', () => {
    const antes: PiezaEnVisor[] = [
      { clave: 'gpu_nvidia', categoria: 'gpu', anclaje: { tipo: 'gpu' }, componenteId: 7 },
    ]
    const despues: PiezaEnVisor[] = [
      {
        ...antes[0]!,
        resaltado: true,
        excesoGpuMm: 25,
        dimensiones: { gpuLengthMm: 400 },
      },
    ]

    expect(identificadorPieza(antes[0]!)).toBe(identificadorPieza(despues[0]!))
    expect(firmaPiezas(antes)).not.toBe(firmaPiezas(despues))
  })

  test('cada ranura lógica usa el anclaje del modelo con su mismo índice', () => {
    expect(RANURA_RAM).toEqual({ A1: 0, A2: 1, B1: 2, B2: 3 })
    expect(RANURAS_RAM).toEqual([RANURA_RAM.A2, RANURA_RAM.B2, RANURA_RAM.A1, RANURA_RAM.B1])
    expect(new Set(RANURAS_RAM).size).toBe(MAX_MODULOS_RAM)
    expect(RANURAS_RAM.map(nombreAnclaRam)).toEqual([
      'anchor_ram_1',
      'anchor_ram_3',
      'anchor_ram_0',
      'anchor_ram_2',
    ])
  })

  test('dos módulos ocupan una ranura de cada canal', () => {
    const ranuras = piezasEnVisor([
      { category: 'memory', quantity: 1, modules: 2, model_key: 'ram_rgb' },
    ]).map((pieza) => (pieza.anclaje.tipo === 'ram' ? pieza.anclaje.ranura : -1))

    // Pares 0-1 y 2-3: los dos primeros módulos no se apilan en el mismo canal.
    expect(ranuras.map((ranura) => Math.floor(ranura / 2))).toEqual([0, 1])
  })
})
