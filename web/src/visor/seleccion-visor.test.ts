/**
 * Selección coherente del visor (spec 4.6).
 *
 * Prueba de integración sin DOM ni WebGL: la secuencia selección visible →
 * pieza sola → Escape → flecha, la salida del modo, los cambios externos, la
 * eliminación de la pieza elegida y las dos entradas (puntero y teclado).
 */
import { describe, expect, test } from 'bun:test'
import { aceptaSeleccion, crearSeleccionVisor } from './seleccion-visor'

const PIEZAS = [7, 9, 12]

describe('selección del visor (4.6)', () => {
  test('en pieza sola Escape no deselecciona y la flecha parte de la pieza visible', () => {
    const seleccion = crearSeleccionVisor(7)

    expect(seleccion.teclear('pieza', PIEZAS, 'limpiar')).toEqual({
      avisar: false,
      seleccion: 7,
    })
    expect(seleccion.actual()).toBe(7)

    // La flecha sigue desde la pieza visible, no desde un null que el
    // contenedor nunca aceptó.
    expect(seleccion.teclear('pieza', PIEZAS, 'siguiente')).toEqual({
      avisar: true,
      seleccion: 9,
    })
    expect(seleccion.actual()).toBe(9)
    expect(seleccion.teclear('pieza', PIEZAS, 'anterior')).toEqual({
      avisar: true,
      seleccion: 7,
    })
  })

  test('fuera de pieza sola Escape limpia y la flecha empieza por el extremo', () => {
    const seleccion = crearSeleccionVisor(9)

    expect(seleccion.teclear('conjunto', PIEZAS, 'limpiar')).toEqual({
      avisar: true,
      seleccion: null,
    })
    expect(seleccion.actual()).toBeNull()

    // Ya limpia, repetir no avisa al contenedor.
    expect(seleccion.teclear('conjunto', PIEZAS, 'limpiar')).toEqual({
      avisar: false,
      seleccion: null,
    })
    expect(seleccion.teclear('despiece', PIEZAS, 'siguiente')).toEqual({
      avisar: true,
      seleccion: 7,
    })
  })

  test('un cambio externo es la base del teclado', () => {
    const seleccion = crearSeleccionVisor(7)
    seleccion.sincronizar(9)

    expect(seleccion.actual()).toBe(9)
    expect(seleccion.teclear('conjunto', PIEZAS, 'siguiente')).toEqual({
      avisar: true,
      seleccion: 12,
    })
    expect(seleccion.teclear('conjunto', PIEZAS, 'anterior')).toEqual({
      avisar: true,
      seleccion: 9,
    })
  })

  test('la pieza eliminada no queda como base', () => {
    const seleccion = crearSeleccionVisor(12)
    seleccion.sincronizar(null)

    expect(seleccion.teclear('conjunto', [7, 9], 'siguiente')).toEqual({
      avisar: true,
      seleccion: 7,
    })

    // Aunque el contenedor no llegue a limpiar, el recorrido se recoloca.
    seleccion.sincronizar(12)
    expect(seleccion.teclear('conjunto', [7, 9], 'anterior')).toEqual({
      avisar: true,
      seleccion: 9,
    })
  })

  test('el puntero comparte la aceptación del teclado', () => {
    const seleccion = crearSeleccionVisor(7)

    // Fondo en pieza sola: rechazado, la pieza visible sigue como base.
    expect(seleccion.proponer('pieza', null)).toEqual({ avisar: false, seleccion: 7 })
    expect(seleccion.actual()).toBe(7)

    // Tocar otra pieza sí se acepta; repetirla no provoca un ciclo de estado.
    expect(seleccion.proponer('pieza', 9)).toEqual({ avisar: true, seleccion: 9 })
    expect(seleccion.proponer('pieza', 9)).toEqual({ avisar: false, seleccion: 9 })

    // Fuera de pieza sola el fondo limpia.
    expect(seleccion.proponer('conjunto', null)).toEqual({ avisar: true, seleccion: null })
  })

  test('aceptaSeleccion documenta la regla de pieza sola', () => {
    expect(aceptaSeleccion('pieza', 7)).toBe(true)
    expect(aceptaSeleccion('pieza', null)).toBe(false)
    expect(aceptaSeleccion('conjunto', null)).toBe(true)
    expect(aceptaSeleccion('despiece', null)).toBe(true)
  })
})
