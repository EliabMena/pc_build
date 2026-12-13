import { describe, expect, test } from 'bun:test'
import { progresoMontajeInicio, estadoDetalleInicio, piezasInicio } from './inicio'

describe('montaje representativo de Inicio', () => {
  test('repite montaje y desmontaje sin salto entre ciclos', () => {
    expect(progresoMontajeInicio(0, true)).toBe(1)
    expect(progresoMontajeInicio(3.5, true)).toBeCloseTo(0.5)
    expect(progresoMontajeInicio(6, true)).toBe(0)
    expect(progresoMontajeInicio(9.5, true)).toBeCloseTo(0.5)
    expect(progresoMontajeInicio(12, true)).toBe(1)
    expect(progresoMontajeInicio(15.5, true)).toBeCloseTo(0.5)
    expect(progresoMontajeInicio(11.999, true)).toBeCloseTo(1)
  })
  test('movimiento reducido mantiene montaje y detalle estáticos', () => {
    expect(progresoMontajeInicio(6, false)).toBe(1)
    expect(estadoDetalleInicio(19, 3, false)).toEqual({ indice: 0, giro: 0, escala: 1 })
  })
  test('alterna solo las piezas disponibles y las cambia fuera de vista', () => {
    expect(estadoDetalleInicio(4, 3, true)).toMatchObject({ indice: 0, escala: 1 })
    expect(estadoDetalleInicio(4, 3, true).giro).toBeCloseTo(Math.PI)
    expect(estadoDetalleInicio(8, 3, true)).toMatchObject({ indice: 1, escala: 0 })
    expect(estadoDetalleInicio(16, 3, true).indice).toBe(2)
    expect(estadoDetalleInicio(24, 3, true).indice).toBe(0)
    expect(estadoDetalleInicio(12, 1, true)).toMatchObject({ indice: 0, escala: 1 })
    expect(estadoDetalleInicio(12, 0, true).indice).toBeNull()
  })
  test('conserva los módulos publicados sin inventar RAM ni piezas ausentes', () => {
    expect(piezasInicio([])).toEqual([])
    const component = { id: 17, category: 'memory' as const, name: 'Memoria de prueba', brand: 'Prueba', key_specs: [], model_key: 'ram_generic' }
    expect(piezasInicio([{ category: 'memory', component, quantity: 1, modules: null }])[0]?.modules).toBeNull()
    expect(piezasInicio([{ category: 'memory', component, quantity: 2, modules: 4 }])[0]).toMatchObject({ id: 17, category: 'memory', quantity: 2, modules: 4, model_key: 'ram_generic' })
  })
})
