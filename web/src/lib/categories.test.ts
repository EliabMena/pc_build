import { describe, expect, test } from 'bun:test'
import {
  CATEGORIAS,
  esCategoria,
  nombreCategoria,
  parsearBusqueda,
  parsearCategoria,
  parsearPagina,
} from './categories'

describe('categorías del catálogo', () => {
  test('cubre las ocho categorías sin repetir', () => {
    expect(CATEGORIAS).toHaveLength(8)
    expect(new Set(CATEGORIAS.map((item) => item.id)).size).toBe(8)
  })

  test('reconoce una categoría válida y rechaza el resto', () => {
    expect(esCategoria('gpu')).toBe(true)
    expect(esCategoria('monitor')).toBe(false)
    expect(esCategoria(7)).toBe(false)
  })

  test('una categoría inválida cae en cpu', () => {
    expect(parsearCategoria('monitor')).toBe('cpu')
    expect(parsearCategoria(undefined)).toBe('cpu')
    expect(parsearCategoria('memory')).toBe('memory')
  })

  test('la página es un entero desde 1', () => {
    expect(parsearPagina('3')).toBe(3)
    expect(parsearPagina(2)).toBe(2)
    expect(parsearPagina('0')).toBe(1)
    expect(parsearPagina('-2')).toBe(1)
    expect(parsearPagina('2.5')).toBe(1)
    expect(parsearPagina('abc')).toBe(1)
  })

  test('la búsqueda recorta espacios y descarta vacíos', () => {
    expect(parsearBusqueda('  rtx  ')).toBe('rtx')
    expect(parsearBusqueda('   ')).toBeUndefined()
    expect(parsearBusqueda(undefined)).toBeUndefined()
  })

  test('el nombre de la categoría está en español', () => {
    expect(nombreCategoria('cpu')).toBe('Procesador')
    expect(nombreCategoria('storage')).toBe('Almacenamiento')
  })
})
