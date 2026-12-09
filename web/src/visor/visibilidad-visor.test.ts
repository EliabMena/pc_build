/**
 * Pausa del visor fuera de pantalla (spec 4.7).
 *
 * El visor debe soltar su ciclo cuando la pestaña está oculta o el contenedor
 * salió de la ventana, y volver a dibujar al reaparecer. Se prueba con
 * observadores falsos: no hay DOM ni WebGL.
 */
import { expect, test } from 'bun:test'
import {
  controlarVisibilidad,
  debePausarVisor,
  type ObservadorVisibilidad,
} from './visibilidad-visor'

function observadorFalso(ocultoInicial: boolean): ObservadorVisibilidad & {
  ocultar: (oculto: boolean) => void
  mostrarPantalla: (enPantalla: boolean) => void
  desconectado: () => boolean
  oyenteDocumento: () => boolean
} {
  let oculto = ocultoInicial
  let avisoDocumento: (() => void) | null = null
  let avisoPantalla: ((enPantalla: boolean) => void) | null = null
  let desconectado = false
  return {
    oculto: () => oculto,
    observarPantalla: (_elemento, aviso) => {
      avisoPantalla = aviso
      return () => {
        desconectado = true
      }
    },
    alCambiarDocumento: (aviso) => {
      avisoDocumento = aviso
      return () => {
        avisoDocumento = null
      }
    },
    ocultar: (nuevo) => {
      oculto = nuevo
      avisoDocumento?.()
    },
    mostrarPantalla: (enPantalla) => avisoPantalla?.(enPantalla),
    desconectado: () => desconectado,
    oyenteDocumento: () => avisoDocumento !== null,
  }
}

test('oculto o fuera de pantalla pausa; visible en ambos sentidos no', () => {
  expect(debePausarVisor(false, true)).toBe(false)
  expect(debePausarVisor(true, false)).toBe(true)
  expect(debePausarVisor(false, false)).toBe(true)
  expect(debePausarVisor(true, true)).toBe(true)
})

test('avisa el estado inicial y solo cambia cuando la señal cambia', () => {
  const observador = observadorFalso(false)
  const avisos: boolean[] = []

  const baja = controlarVisibilidad(observador, {} as Element, (pausado) => {
    avisos.push(pausado)
  })

  expect(avisos).toEqual([false])
  observador.mostrarPantalla(true)
  expect(avisos).toEqual([false])
  observador.ocultar(true)
  expect(avisos).toEqual([false, true])
  observador.ocultar(false)
  expect(avisos).toEqual([false, true, false])
  observador.mostrarPantalla(false)
  expect(avisos).toEqual([false, true, false, true])

  baja()
  expect(observador.desconectado()).toBe(true)
  expect(observador.oyenteDocumento()).toBe(false)
})

test('si la pestaña empieza oculta, la primera señal pausa', () => {
  const observador = observadorFalso(true)
  const avisos: boolean[] = []

  const baja = controlarVisibilidad(observador, {} as Element, (pausado) => {
    avisos.push(pausado)
  })

  expect(avisos).toEqual([true])
  observador.ocultar(false)
  expect(avisos).toEqual([true, false])
  baja()
})
