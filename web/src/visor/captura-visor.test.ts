/**
 * Captura del visor (spec 4.7).
 *
 * Deja escrito que la captura nunca renderiza con el visor pausado (pestaña
 * oculta o contenedor fuera de pantalla) y que la UI recibe un motivo propio
 * para cada fallo. La escena real monta este mismo módulo antes de dibujar.
 */
import { expect, test } from 'bun:test'
import { mensajeCapturaFallida, motivoCaptura } from './captura-visor'

test('con el visor pausado la captura no renderiza aunque haya tamaño', () => {
  expect(motivoCaptura(true, 800, 600)).toBe('visor-oculto')
  expect(motivoCaptura(true, 0, 0)).toBe('visor-oculto')
})

test('sin tamaño de lienzo no hay captura', () => {
  expect(motivoCaptura(false, 0, 600)).toBe('lienzo-vacio')
  expect(motivoCaptura(false, 800, 0)).toBe('lienzo-vacio')
  expect(motivoCaptura(false, -1, 600)).toBe('lienzo-vacio')
})

test('visible y con tamaño sí se puede capturar', () => {
  expect(motivoCaptura(false, 800, 600)).toBeNull()
})

test('cada motivo tiene un mensaje propio, en español', () => {
  const oculto = mensajeCapturaFallida('visor-oculto')
  const vacio = mensajeCapturaFallida('lienzo-vacio')
  const navegador = mensajeCapturaFallida('navegador')

  expect(oculto).toContain('visible')
  expect(vacio).toContain('tamaño')
  expect(navegador).toContain('navegador')
  expect(new Set([oculto, vacio, navegador]).size).toBe(3)
})
