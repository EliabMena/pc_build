import { describe, expect, test } from 'bun:test'
import { etiquetaCampo, filasEspecificacion } from './specs'

describe('especificaciones en la ficha de pieza', () => {
  test('un procesador muestra socket, consumo y gráficos integrados', () => {
    const filas = filasEspecificacion({
      socket: 'AM5',
      tdp_w: 105,
      integrated_graphics: 'Radeon',
    })

    expect(filas).toEqual([
      { etiqueta: 'Socket', valor: 'AM5' },
      { etiqueta: 'Consumo típico', valor: '105 W' },
      { etiqueta: 'Gráficos integrados', valor: 'Radeon' },
    ])
  })

  test('un dato ausente se dice, nunca se completa solo', () => {
    const filas = filasEspecificacion({
      socket: null,
      tdp_w: null,
      integrated_graphics: null,
    })

    expect(filas).toEqual([
      { etiqueta: 'Socket', valor: 'Sin dato' },
      { etiqueta: 'Consumo típico', valor: 'Sin dato' },
      { etiqueta: 'Gráficos integrados', valor: 'Sin dato' },
    ])
  })

  test('una GPU incluye sus conectores de energía declarados', () => {
    const filas = filasEspecificacion(
      { chip_manufacturer: 'NVIDIA', length_mm: 304, power_consumption_w: 320 },
      [{ connector_type: '8pin', quantity: 2 }],
    )

    expect(filas).toEqual([
      { etiqueta: 'Fabricante del chip', valor: 'NVIDIA' },
      { etiqueta: 'Longitud', valor: '304 mm' },
      { etiqueta: 'Consumo', valor: '320 W' },
      { etiqueta: 'Conectores de energía', valor: '2 × 8pin' },
    ])
  })

  test('la memoria traduce sus valores y listas', () => {
    const filas = filasEspecificacion({
      memory_type: 'DDR5',
      module_count: 2,
      capacity_gb: 32,
      speed_mhz: 6000,
      lighting: true,
    })

    expect(filas).toEqual([
      { etiqueta: 'Tipo de memoria', valor: 'DDR5' },
      { etiqueta: 'Módulos del kit', valor: '2' },
      { etiqueta: 'Capacidad', valor: '32 GB' },
      { etiqueta: 'Velocidad', valor: '6000 MHz' },
      { etiqueta: 'Iluminación RGB', valor: 'Sí' },
    ])
  })

  test('el gabinete junta los formatos y radiadores admitidos', () => {
    const filas = filasEspecificacion({
      supported_motherboard_form_factors: ['ATX', 'mATX'],
      max_gpu_length_mm: 360,
      max_cooler_height_mm: null,
      supported_radiators_mm: [240, 360],
    })

    expect(filas).toEqual([
      { etiqueta: 'Formatos de placa admitidos', valor: 'ATX, mATX' },
      { etiqueta: 'Longitud máxima de GPU', valor: '360 mm' },
      { etiqueta: 'Altura máxima de cooler', valor: 'Sin dato' },
      { etiqueta: 'Radiadores admitidos', valor: '240 mm, 360 mm' },
    ])
  })

  test('los nombres técnicos de campos faltantes se leen en español', () => {
    expect(etiquetaCampo('model_key')).toBe('Modelo 3D')
    expect(etiquetaCampo('reference_price')).toBe('Precio de referencia')
    expect(etiquetaCampo('power_connectors')).toBe('Conectores de energía')
    expect(etiquetaCampo('socket')).toBe('Socket')
    expect(etiquetaCampo('campo_desconocido')).toBe('campo_desconocido')
  })
})
