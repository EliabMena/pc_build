/**
 * Atributos accesibles del contenedor del visor (spec 4.5).
 *
 * El contenedor debe recibir foco, tener nombre y describir cómo recorrer las
 * piezas con el teclado. Módulo puro: no monta la escena ni WebGL.
 */
import { expect, test } from 'bun:test'
import {
  ETIQUETA_VISOR,
  INSTRUCCIONES_VISOR,
  ROL_VISOR,
  atributosVisor,
} from './accesibilidad-visor'

test('el contenedor recibe foco y apunta a sus instrucciones', () => {
  const atributos = atributosVisor('instrucciones-visor')

  expect(atributos.role).toBe(ROL_VISOR)
  expect(atributos.role).toBe('application')
  expect(atributos.tabIndex).toBe(0)
  expect(atributos['aria-label']).toBe(ETIQUETA_VISOR)
  expect(atributos['aria-describedby']).toBe('instrucciones-visor')
})

test('las instrucciones explican el teclado sin prometer compatibilidad', () => {
  expect(INSTRUCCIONES_VISOR).toContain('flechas')
  expect(INSTRUCCIONES_VISOR).toContain('Inicio')
  expect(INSTRUCCIONES_VISOR).toContain('Fin')
  expect(INSTRUCCIONES_VISOR).toContain('Escape')
  expect(INSTRUCCIONES_VISOR).not.toContain('compatible')
})
