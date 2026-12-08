import { describe, expect, test } from 'bun:test'
import { formatearConsumo, formatearEntero, formatearPrecio } from './format'

describe('formato de cifras', () => {
  test('un precio faltante se muestra como "Sin precio"', () => {
    expect(formatearPrecio(null)).toBe('Sin precio')
    expect(formatearPrecio(undefined)).toBe('Sin precio')
    expect(formatearPrecio(Number.NaN)).toBe('Sin precio')
  })

  test('el precio usa dólares con dos decimales', () => {
    expect(formatearPrecio(1299)).toBe('$1,299.00')
    expect(formatearPrecio(89.5)).toBe('$89.50')
    expect(formatearPrecio(0)).toBe('$0.00')
  })

  test('el consumo sin dato se declara explícitamente', () => {
    expect(formatearConsumo(null)).toBe('Sin dato')
    expect(formatearConsumo(320)).toBe('320 W')
  })

  test('los enteros llevan separadores', () => {
    expect(formatearEntero(15000)).toBe('15.000')
  })
})
