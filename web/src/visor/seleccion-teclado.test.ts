/**
 * Selección del visor con el teclado (spec 4.5).
 *
 * Módulo puro: comprueba el recorrido en ciclo de las piezas colocadas y que el
 * resto de las teclas (Tab incluido) no consume el foco.
 */
import { describe, expect, test } from 'bun:test'
import { accionTeclado, siguienteComponente } from './seleccion-teclado'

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
