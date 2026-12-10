import { describe, expect, test } from 'bun:test'
import { especificacionesClave } from './key-specs'

describe('especificaciones clave del listado', () => {
  test('un procesador muestra socket, TDP y gráficos con su unidad', () => {
    const specs = especificacionesClave([
      { field: 'socket', value: 'AM5' },
      { field: 'tdp_w', value: 105 },
      { field: 'integrated_graphics', value: 'Radeon' },
    ])

    expect(specs).toEqual([
      { campo: 'socket', etiqueta: 'Socket', valor: 'AM5' },
      { campo: 'tdp_w', etiqueta: 'TDP', valor: '105 W' },
      { campo: 'integrated_graphics', etiqueta: 'Gráficos', valor: 'Radeon' },
    ])
  })

  test('omite valores nulos, vacíos y campos repetidos', () => {
    const specs = especificacionesClave([
      { field: 'socket', value: '  ' },
      { field: 'tdp_w', value: 65 },
      { field: 'tdp_w', value: 95 },
      { field: 'integrated_graphics', value: [] },
      { field: 'memory_type', value: 'DDR5' },
    ])

    expect(specs).toEqual([
      { campo: 'tdp_w', etiqueta: 'TDP', valor: '65 W' },
      { campo: 'memory_type', etiqueta: 'Memoria', valor: 'DDR5' },
    ])
  })

  test('limita a cuatro chips y formatea listas con unidad', () => {
    const specs = especificacionesClave([
      { field: 'supported_motherboard_form_factors', value: ['ATX', 'mATX'] },
      { field: 'max_gpu_length_mm', value: 360 },
      { field: 'max_cooler_height_mm', value: 170 },
      { field: 'supported_radiators_mm', value: [240, 360] },
      { field: 'sobrante', value: 'no se muestra' },
    ])

    expect(specs).toHaveLength(4)
    expect(specs.map((spec) => spec.valor)).toEqual([
      'ATX, mATX',
      '360 mm',
      '170 mm',
      '240, 360 mm',
    ])
  })

  test('las listas vacías se omiten y no crean chips vacíos', () => {
    const specs = especificacionesClave([
      { field: 'supported_sockets', value: [] },
      { field: 'supported_radiators_mm', value: [] },
      { field: 'supported_motherboard_form_factors', value: ['', '  '] },
      { field: 'cooler_type', value: 'Aire' },
    ])

    expect(specs).toEqual([{ campo: 'cooler_type', etiqueta: 'Tipo', valor: 'Aire' }])
    expect(specs.every((spec) => spec.valor.trim() !== '')).toBe(true)
  })

  test('una respuesta sin key_specs no produce chips', () => {
    expect(especificacionesClave(undefined)).toEqual([])
    expect(especificacionesClave(null)).toEqual([])
    expect(especificacionesClave([])).toEqual([])
  })
})
