import { describe, expect, test } from 'bun:test'
import {
  categoriaAceptaRam,
  categoriaAceptaSocket,
  parsearFiltrosCatalogo,
  valorOrden,
} from './catalog-filters'

describe('filtros del catálogo en la URL', () => {
  test('sin parámetros parte de procesadores y sin filtros', () => {
    expect(parsearFiltrosCatalogo({})).toEqual({ categoria: 'cpu' })
  })

  test('lee la categoría, la búsqueda y recorta espacios', () => {
    const filtros = parsearFiltrosCatalogo({
      categoria: 'gpu',
      q: '  rtx  ',
      marca: '  NVIDIA ',
      socket: ' AM5 ',
      ram: ' DDR5 ',
    })
    expect(filtros.categoria).toBe('gpu')
    expect(filtros.q).toBe('rtx')
    expect(filtros.marca).toBe('NVIDIA')
  })

  test('una categoría inválida cae en cpu', () => {
    expect(parsearFiltrosCatalogo({ categoria: 'monitor' }).categoria).toBe('cpu')
  })

  test('solo conserva socket en procesador y placa madre', () => {
    expect(parsearFiltrosCatalogo({ categoria: 'cpu', socket: 'AM5' }).socket).toBe('AM5')
    expect(parsearFiltrosCatalogo({ categoria: 'motherboard', socket: 'AM5' }).socket).toBe(
      'AM5',
    )
    expect(parsearFiltrosCatalogo({ categoria: 'gpu', socket: 'AM5' }).socket).toBeUndefined()
    expect(
      parsearFiltrosCatalogo({ categoria: 'memory', socket: 'AM5' }).socket,
    ).toBeUndefined()
  })

  test('solo conserva el tipo de memoria en placa madre y memoria', () => {
    expect(parsearFiltrosCatalogo({ categoria: 'memory', ram: 'DDR5' }).ram).toBe('DDR5')
    expect(
      parsearFiltrosCatalogo({ categoria: 'motherboard', ram: 'DDR5' }).ram,
    ).toBe('DDR5')
    expect(parsearFiltrosCatalogo({ categoria: 'cpu', ram: 'DDR5' }).ram).toBeUndefined()
    expect(parsearFiltrosCatalogo({ categoria: 'storage', ram: 'DDR5' }).ram).toBeUndefined()
  })

  test('los precios se leen como números no negativos', () => {
    const filtros = parsearFiltrosCatalogo({ min: '150.5', max: 400 })
    expect(filtros.min).toBe(150.5)
    expect(filtros.max).toBe(400)
    expect(parsearFiltrosCatalogo({ min: '0' }).min).toBe(0)
    expect(parsearFiltrosCatalogo({ min: '-4' }).min).toBeUndefined()
    expect(parsearFiltrosCatalogo({ max: 'abc' }).max).toBeUndefined()
    expect(parsearFiltrosCatalogo({ max: '' }).max).toBeUndefined()
  })

  test('el orden acepta nombre o precio y una dirección válida', () => {
    expect(parsearFiltrosCatalogo({ orden: 'price', dir: 'desc' })).toMatchObject({
      orden: 'price',
      dir: 'desc',
    })
    expect(parsearFiltrosCatalogo({ orden: 'name', dir: 'asc' })).toMatchObject({
      orden: 'name',
      dir: 'asc',
    })
    expect(parsearFiltrosCatalogo({ orden: 'rendimiento' }).orden).toBeUndefined()
    expect(parsearFiltrosCatalogo({ dir: 'arriba' }).dir).toBeUndefined()
  })

  test('la página uno y los valores inválidos no ensucian la URL', () => {
    expect(parsearFiltrosCatalogo({ pagina: '1' }).pagina).toBeUndefined()
    expect(parsearFiltrosCatalogo({ pagina: '3' }).pagina).toBe(3)
    expect(parsearFiltrosCatalogo({ pagina: 'abc' }).pagina).toBeUndefined()
  })

  test('la ficha abierta es un identificador positivo', () => {
    expect(parsearFiltrosCatalogo({ pieza: '7' }).pieza).toBe(7)
    expect(parsearFiltrosCatalogo({ pieza: '0' }).pieza).toBeUndefined()
    expect(parsearFiltrosCatalogo({ pieza: '2.5' }).pieza).toBeUndefined()
    expect(parsearFiltrosCatalogo({ pieza: 'abc' }).pieza).toBeUndefined()
  })

  test('sabe qué categorías admiten cada filtro', () => {
    expect(categoriaAceptaSocket('cpu')).toBe(true)
    expect(categoriaAceptaSocket('motherboard')).toBe(true)
    expect(categoriaAceptaSocket('gpu')).toBe(false)
    expect(categoriaAceptaRam('motherboard')).toBe(true)
    expect(categoriaAceptaRam('memory')).toBe(true)
    expect(categoriaAceptaRam('cpu')).toBe(false)
  })

  test('el selector de orden viaja en un solo valor', () => {
    expect(valorOrden({ categoria: 'cpu' })).toBe('name-asc')
    expect(valorOrden({ categoria: 'cpu', orden: 'price', dir: 'desc' })).toBe('price-desc')
    expect(valorOrden({ categoria: 'cpu', orden: 'name', dir: 'asc' })).toBe('name-asc')
  })

  test('el filtro de solo compatibles se lee de la URL', () => {
    expect(parsearFiltrosCatalogo({ soloCompatible: '1' })).toMatchObject({
      soloCompatible: true,
    })
    expect(parsearFiltrosCatalogo({ soloCompatible: 'true' })).toMatchObject({
      soloCompatible: true,
    })
    expect(parsearFiltrosCatalogo({ soloCompatible: '0' }).soloCompatible).toBeUndefined()
    expect(parsearFiltrosCatalogo({}).soloCompatible).toBeUndefined()
  })
})
