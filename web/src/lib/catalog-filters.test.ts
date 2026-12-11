import { describe, expect, test } from 'bun:test'
import {
  categoriaAceptaRam,
  categoriaAceptaSocket,
  crearTemporizadorFiltros,
  ESPERA_FILTROS_MS,
  filtrosDesdeTexto,
  firmaFiltros,
  limpiarFiltrosCatalogo,
  parsearFiltrosCatalogo,
  textoDesdeFiltros,
  validarTextoFiltros,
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

describe('filtros vivos del catálogo', () => {
  test('los campos de texto parten de la URL y vuelven a ella', () => {
    const filtros = parsearFiltrosCatalogo({
      categoria: 'cpu',
      q: ' ryzen ',
      marca: 'AMD',
      socket: 'AM5',
      min: '100',
    })
    expect(textoDesdeFiltros(filtros)).toEqual({
      q: 'ryzen',
      marca: 'AMD',
      socket: 'AM5',
      ram: '',
      min: '100',
      max: '',
    })
  })

  test('lo tecleado se recorta, se convierte en números y reinicia la página', () => {
    const actual = parsearFiltrosCatalogo({
      categoria: 'gpu',
      orden: 'price',
      dir: 'desc',
      pagina: '4',
      pieza: '9',
    })
    const siguiente = filtrosDesdeTexto(actual, {
      q: '  rtx 4070 ',
      marca: ' NVIDIA ',
      socket: 'AM5',
      ram: 'DDR5',
      min: '250.5',
      max: '',
    })

    expect(siguiente).toEqual({
      categoria: 'gpu',
      q: 'rtx 4070',
      marca: 'NVIDIA',
      min: 250.5,
      orden: 'price',
      dir: 'desc',
    })
  })

  test('socket y memoria solo se conservan en las categorías que los admiten', () => {
    const cpu = parsearFiltrosCatalogo({ categoria: 'cpu' })
    expect(
      filtrosDesdeTexto(cpu, {
        q: '',
        marca: '',
        socket: 'AM5',
        ram: '',
        min: '',
        max: '',
      }).socket,
    ).toBe('AM5')

    const memory = parsearFiltrosCatalogo({ categoria: 'memory' })
    expect(
      filtrosDesdeTexto(memory, {
        q: '',
        marca: '',
        socket: '',
        ram: 'DDR5',
        min: '',
        max: '',
      }).ram,
    ).toBe('DDR5')
  })

  test('los precios inválidos o cruzados no se aplican', () => {
    expect(
      validarTextoFiltros({ q: '', marca: '', socket: '', ram: '', min: 'abc', max: '' }),
    ).toBe('Escribe precios válidos, sin letras ni signos.')
    expect(
      validarTextoFiltros({ q: '', marca: '', socket: '', ram: '', min: '-2', max: '' }),
    ).toBe('Escribe precios válidos, sin letras ni signos.')
    expect(
      validarTextoFiltros({ q: '', marca: '', socket: '', ram: '', min: '500', max: '100' }),
    ).toBe('El precio mínimo no puede ser mayor que el máximo.')
    expect(
      validarTextoFiltros({ q: '', marca: '', socket: '', ram: '', min: '100', max: '500' }),
    ).toBeUndefined()
    expect(
      validarTextoFiltros({ q: '', marca: '', socket: '', ram: '', min: '', max: '' }),
    ).toBeUndefined()
  })

  test('limpiar conserva categoría y orden, y quita el resto', () => {
    const actual = parsearFiltrosCatalogo({
      categoria: 'motherboard',
      q: 'b650',
      marca: 'MSI',
      socket: 'AM5',
      ram: 'DDR5',
      min: '100',
      max: '300',
      orden: 'price',
      dir: 'asc',
      pagina: '2',
      pieza: '4',
      soloCompatible: '1',
    })

    expect(limpiarFiltrosCatalogo(actual)).toEqual({
      categoria: 'motherboard',
      orden: 'price',
      dir: 'asc',
    })
  })

  test('la firma distingue cada filtro y no depende del objeto', () => {
    const base = parsearFiltrosCatalogo({ categoria: 'cpu', q: 'ryzen' })
    expect(firmaFiltros(base)).toBe(
      firmaFiltros(parsearFiltrosCatalogo({ categoria: 'cpu', q: '  ryzen ' })),
    )
    expect(firmaFiltros(base)).not.toBe(firmaFiltros({ ...base, q: 'intel' }))
    expect(firmaFiltros({ categoria: 'cpu' })).not.toBe(
      firmaFiltros({ categoria: 'cpu', soloCompatible: true }),
    )
  })

  test('la espera solo aplica lo último tecleado', () => {
    const reloj: {
      tarea: (() => void) | null
      retraso: number | null
      cancelaciones: number
    } = { tarea: null, retraso: null, cancelaciones: 0 }

    const temporizador = crearTemporizadorFiltros(ESPERA_FILTROS_MS, {
      programar(accion, retraso) {
        reloj.tarea = accion
        reloj.retraso = retraso
        return 1
      },
      cancelar() {
        reloj.cancelaciones += 1
      },
    })

    const aplicados: string[] = []
    temporizador.programar(() => aplicados.push('r'))
    temporizador.programar(() => aplicados.push('rt'))
    temporizador.programar(() => aplicados.push('rtx'))

    expect(reloj.retraso).toBe(300)
    expect(aplicados).toEqual([])
    expect(reloj.cancelaciones).toBe(2)

    reloj.tarea?.()
    expect(aplicados).toEqual(['rtx'])
  })

  test('volcar aplica ya lo pendiente y cancelar lo descarta', () => {
    const reloj: { tarea: (() => void) | null } = { tarea: null }

    const temporizador = crearTemporizadorFiltros(ESPERA_FILTROS_MS, {
      programar(accion) {
        reloj.tarea = accion
        return 1
      },
      cancelar() {
        reloj.tarea = null
      },
    })

    const aplicados: string[] = []
    temporizador.programar(() => aplicados.push('rtx'))
    temporizador.volcar()
    expect(aplicados).toEqual(['rtx'])
    reloj.tarea?.()
    expect(aplicados).toEqual(['rtx'])

    temporizador.programar(() => aplicados.push('amd'))
    temporizador.cancelar()
    reloj.tarea?.()
    expect(aplicados).toEqual(['rtx'])
  })
})
