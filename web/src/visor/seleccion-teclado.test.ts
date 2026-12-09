/**
 * Selección del visor con el teclado (spec 4.5).
 *
 * Módulo puro: comprueba el recorrido en ciclo de las piezas colocadas y que el
 * resto de las teclas (Tab incluido) no consume el foco.
 */
import { describe, expect, test } from 'bun:test'
import { accionTeclado, avanzarSeleccion, seleccionVigente, siguienteComponente } from './seleccion-teclado'

describe('accionTeclado', () => {
  test('las flechas recorren y Escape quita la selección', () => {
    expect(accionTeclado('ArrowRight')).toBe('siguiente')
    expect(accionTeclado('ArrowDown')).toBe('siguiente')
    expect(accionTeclado('ArrowLeft')).toBe('anterior')
    expect(accionTeclado('ArrowUp')).toBe('anterior')
    expect(accionTeclado('Home')).toBe('primera')
    expect(accionTeclado('End')).toBe('ultima')
    expect(accionTeclado('Escape')).toBe('limpiar')
  })

  test('Tab y el resto de las teclas no atrapan el foco', () => {
    expect(accionTeclado('Tab')).toBeNull()
    expect(accionTeclado('Enter')).toBeNull()
    expect(accionTeclado('a')).toBeNull()
    expect(accionTeclado('Shift')).toBeNull()
  })
})

describe('siguienteComponente', () => {
  const PIEZAS = [7, 9, 12]

  test('avanza y retrocede en ciclo desde la selección actual', () => {
    expect(siguienteComponente(PIEZAS, 7, 'siguiente')).toBe(9)
    expect(siguienteComponente(PIEZAS, 9, 'siguiente')).toBe(12)
    expect(siguienteComponente(PIEZAS, 12, 'siguiente')).toBe(7)
    expect(siguienteComponente(PIEZAS, 7, 'anterior')).toBe(12)
  })

  test('sin selección empieza por el extremo que corresponde', () => {
    expect(siguienteComponente(PIEZAS, null, 'siguiente')).toBe(7)
    expect(siguienteComponente(PIEZAS, null, 'anterior')).toBe(12)
    expect(siguienteComponente(PIEZAS, null, 'primera')).toBe(7)
    expect(siguienteComponente(PIEZAS, null, 'ultima')).toBe(12)
  })

  test('una selección que ya no está en la lista se recoloca', () => {
    expect(siguienteComponente(PIEZAS, 99, 'siguiente')).toBe(7)
    expect(siguienteComponente(PIEZAS, 99, 'anterior')).toBe(12)
  })

  test('sin piezas o al limpiar no selecciona nada', () => {
    expect(siguienteComponente([], 7, 'siguiente')).toBeNull()
    expect(siguienteComponente([], null, 'primera')).toBeNull()
    expect(siguienteComponente(PIEZAS, 9, 'limpiar')).toBeNull()
  })
})

describe('selección vigente del teclado (4.6)', () => {
  const PIEZAS = [7, 9, 12]

  test('cambiar la selección externa mueve el punto de partida del teclado', () => {
    expect(seleccionVigente(9, PIEZAS)).toBe(9)
    expect(avanzarSeleccion(PIEZAS, 9, 'siguiente')).toEqual({ seleccion: 12, cambio: true })
    expect(avanzarSeleccion(PIEZAS, 9, 'anterior')).toEqual({ seleccion: 7, cambio: true })
  })

  test('una pieza retirada no queda como base: el recorrido se recoloca', () => {
    expect(seleccionVigente(99, PIEZAS)).toBeNull()
    expect(avanzarSeleccion(PIEZAS, 99, 'siguiente')).toEqual({ seleccion: 7, cambio: true })
    expect(avanzarSeleccion(PIEZAS, 99, 'anterior')).toEqual({ seleccion: 12, cambio: true })
    expect(avanzarSeleccion([], 99, 'siguiente')).toEqual({ seleccion: null, cambio: true })
  })

  test('no repite el aviso cuando la selección no cambia', () => {
    expect(avanzarSeleccion([7], 7, 'siguiente')).toEqual({ seleccion: 7, cambio: false })
    expect(avanzarSeleccion([7], 7, 'limpiar')).toEqual({ seleccion: null, cambio: true })
    expect(avanzarSeleccion([7], null, 'limpiar')).toEqual({ seleccion: null, cambio: false })
    expect(avanzarSeleccion([], null, 'siguiente')).toEqual({ seleccion: null, cambio: false })
  })
})
