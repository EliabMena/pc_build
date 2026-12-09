import { describe, expect, test } from 'bun:test'
import { siguienteIndiceFoco } from './foco-modal'

describe('foco del modal', () => {
  test('avanza y vuelve al inicio al llegar al final', () => {
    expect(siguienteIndiceFoco(0, 3, false)).toBe(1)
    expect(siguienteIndiceFoco(2, 3, false)).toBe(0)
  })

  test('retrocede y vuelve al final al estar en el inicio', () => {
    expect(siguienteIndiceFoco(1, 3, true)).toBe(0)
    expect(siguienteIndiceFoco(0, 3, true)).toBe(2)
  })

  test('si el foco está fuera del modal entra por el extremo correcto', () => {
    expect(siguienteIndiceFoco(-1, 3, false)).toBe(0)
    expect(siguienteIndiceFoco(-1, 3, true)).toBe(2)
  })

  test('sin controles enfocables no hay destino', () => {
    expect(siguienteIndiceFoco(0, 0, false)).toBe(-1)
  })
})
