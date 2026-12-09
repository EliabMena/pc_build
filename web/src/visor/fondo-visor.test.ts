import { expect, test } from 'bun:test'
import { colorDesdeCss, colorFondoVisor, FONDO_VISOR, temaDesdeClases } from './fondo-visor'

test('parsea los colores hex y rgb que exponen las variables CSS', () => {
  expect(colorDesdeCss('#141417')).toBe(0x141417)
  expect(colorDesdeCss('#FFF')).toBe(0xffffff)
  expect(colorDesdeCss('rgb(247, 247, 248)')).toBe(0xf7f7f8)
  expect(colorDesdeCss('rgb(20 20 23)')).toBe(0x141417)
  expect(colorDesdeCss('rgba(20, 20, 23, 0.5)')).toBe(0x141417)
})

test('un valor CSS ausente o ajeno no se convierte en color', () => {
  expect(colorDesdeCss('')).toBeNull()
  expect(colorDesdeCss('   ')).toBeNull()
  expect(colorDesdeCss('var(--surface)')).toBeNull()
  expect(colorDesdeCss('transparent')).toBeNull()
  expect(colorDesdeCss(null)).toBeNull()
  expect(colorDesdeCss(undefined)).toBeNull()
})

test('sin variable CSS el fondo cae al color del tema, nunca a un fijo oscuro', () => {
  expect(colorFondoVisor('', 'light')).toBe(FONDO_VISOR.light)
  expect(colorFondoVisor('', 'dark')).toBe(FONDO_VISOR.dark)
  expect(FONDO_VISOR.light).not.toBe(FONDO_VISOR.dark)
})

test('la variable CSS del tema manda sobre el color de respaldo', () => {
  expect(colorFondoVisor('#ffffff', 'dark')).toBe(0xffffff)
  expect(colorFondoVisor('rgb(9, 9, 11)', 'light')).toBe(0x09090b)
})

test('el tema se lee de la clase exacta dark del documento', () => {
  expect(temaDesdeClases('dark')).toBe('dark')
  expect(temaDesdeClases('foo dark bar')).toBe('dark')
  expect(temaDesdeClases('')).toBe('light')
  expect(temaDesdeClases('dark-mode')).toBe('light')
  expect(temaDesdeClases('mi-dark')).toBe('light')
})
