import { describe, expect, test } from 'bun:test'
import { progresoMontajeInicio, piezasInicio } from './inicio'

describe('montaje representativo de Inicio', () => {
  test('limita el scroll y respeta movimiento reducido y dispositivos modestos', () => {
    expect(progresoMontajeInicio(800, 400, true, 800)).toBe(0)
    expect(progresoMontajeInicio(400, 400, true, 800)).toBe(0.5)
    expect(progresoMontajeInicio(0, 400, true, 800)).toBe(1)
    expect(progresoMontajeInicio(-800, 400, true)).toBe(1)
    expect(progresoMontajeInicio(100, 400, false)).toBe(1)
    expect(progresoMontajeInicio(0, 0, true)).toBe(1)
  })
  test('conserva los módulos publicados sin inventar RAM ni piezas ausentes', () => {
    expect(piezasInicio([])).toEqual([])
    const component = { id: 17, category: 'memory' as const, name: 'Memoria de prueba', brand: 'Prueba', key_specs: [], model_key: 'ram_generic' }
    expect(piezasInicio([{ category: 'memory', component, quantity: 1, modules: null }])[0]?.modules).toBeNull()
    expect(piezasInicio([{ category: 'memory', component, quantity: 2, modules: 4 }])[0]).toMatchObject({ id: 17, category: 'memory', quantity: 2, modules: 4, model_key: 'ram_generic' })
  })
})
