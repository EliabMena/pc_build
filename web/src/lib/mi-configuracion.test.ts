import { describe, expect, test } from 'bun:test'
import { agregarPieza, CLAVE_MI_CONFIGURACION, leerPiezas, quitarPieza, actualizarCantidad, reemplazarPieza, textoAgregarPieza } from './mi-configuracion'

function almacen(inicial?: string) {
  let valor = inicial ?? null
  return {
    getItem(clave: string) {
      return clave === CLAVE_MI_CONFIGURACION ? valor : null
    },
    setItem(clave: string, nuevo: string) {
      if (clave === CLAVE_MI_CONFIGURACION) {
        valor = nuevo
      }
    },
    get valor() {
      return valor
    },
  }
}

const cpu = {
  id: 7,
  category: 'cpu' as const,
  brand: 'AMD',
  name: 'Ryzen sintético',
  reference_price: 199.5,
  model_key: null,
}

const gpu = {
  id: 9,
  category: 'gpu' as const,
  brand: 'NVIDIA',
  name: 'GPU sintética',
  reference_price: null,
  model_key: 'gpu_triple_fan',
}

describe('mi configuración en el navegador', () => {
  test('sin datos guardados la lista está vacía', () => {
    expect(leerPiezas(almacen())).toEqual([])
    expect(leerPiezas(almacen('{'))).toEqual([])
    expect(leerPiezas(almacen('{"id":1}'))).toEqual([])
  })

  test('agregar guarda la pieza con cantidad uno', () => {
    const memoria = almacen()
    const piezas = agregarPieza(memoria, cpu)

    expect(piezas).toHaveLength(1)
    expect(piezas[0]).toMatchObject({
      id: 7,
      category: 'cpu',
      name: 'Ryzen sintético',
      reference_price: 199.5,
      quantity: 1,
    })
    expect(JSON.parse(memoria.valor ?? '[]')).toHaveLength(1)
  })

  test('agregar otra pieza de la misma categoría la reemplaza', () => {
    const memoria = almacen()
    agregarPieza(memoria, cpu)
    const piezas = agregarPieza(memoria, {
      ...cpu,
      id: 8,
      name: 'Ryzen más nuevo',
    })

    expect(piezas).toHaveLength(1)
    expect(piezas[0]?.id).toBe(8)
  })

  test('las categorías distintas se conservan', () => {
    const memoria = almacen()
    agregarPieza(memoria, cpu)
    const piezas = agregarPieza(memoria, gpu)

    expect(piezas.map((pieza) => pieza.category)).toEqual(['cpu', 'gpu'])
    expect(piezas[1]?.reference_price).toBeNull()
  })

  test('conserva el model_key para que el visor elija el modelo 3D', () => {
    const memoria = almacen()
    agregarPieza(memoria, gpu)
    agregarPieza(memoria, cpu)

    expect(leerPiezas(memoria).map(({ category, model_key }) => [category, model_key])).toEqual([
      ['gpu', 'gpu_triple_fan'],
      ['cpu', null],
    ])
  })

  test('las piezas guardadas sin model_key siguen siendo válidas', () => {
    const memoria = almacen(
      JSON.stringify([{ id: 7, category: 'cpu', brand: 'AMD', name: 'Válida', quantity: 1 }]),
    )

    expect(leerPiezas(memoria)[0]?.model_key).toBeNull()
  })

  test('las entradas dañadas se descartan al leer', () => {
    const memoria = almacen(
      JSON.stringify([
        { id: 7, category: 'cpu', brand: 'AMD', name: 'Válida', quantity: 1 },
        { id: 'rota', category: 'gpu' },
        { id: 4, category: 'monitor', brand: 'X', name: 'No', quantity: 1 },
        null,
      ]),
    )

    expect(leerPiezas(memoria)).toHaveLength(1)
    expect(leerPiezas(memoria)[0]?.name).toBe('Válida')
  })

  test('si el navegador no deja guardar, la pieza igual se devuelve en memoria', () => {
    const memoria = {
      getItem: () => null,
      setItem: () => {
        throw new Error('sin espacio')
      },
    }

    expect(agregarPieza(memoria, cpu)).toHaveLength(1)
  })

  test('permite varias unidades de almacenamiento y ajustar cantidad de RAM', () => {
    const memoria = almacen()
    agregarPieza(memoria, { ...cpu, category: 'memory', id: 30, name: 'Kit RAM' })
    actualizarCantidad(memoria, 30, 2)
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 40, name: 'SSD A' })
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 41, name: 'SSD B' })

    expect(leerPiezas(memoria).map(({ id, quantity }) => [id, quantity])).toEqual([
      [30, 2],
      [40, 1],
      [41, 1],
    ])
  })

  test('agregar de nuevo la misma unidad suma su cantidad', () => {
    const memoria = almacen()
    const unidad = { ...gpu, id: 40, category: 'storage' as const, name: 'SSD' }
    agregarPieza(memoria, unidad)
    actualizarCantidad(memoria, 40, 2)

    expect(agregarPieza(memoria, unidad).map(({ id, quantity }) => [id, quantity])).toEqual([
      [40, 3],
    ])
  })

  test('no permite que sumar unidades supere el máximo aceptado', () => {
    const memoria = almacen(
      JSON.stringify([{ id: 40, category: 'storage', brand: 'X', name: 'SSD', quantity: 32767 }]),
    )

    expect(agregarPieza(memoria, { ...gpu, id: 40, category: 'storage' })[0]?.quantity).toBe(32767)
  })

  test('quantity respeta rango positivo hasta 32767', () => {
    const memoria = almacen()
    agregarPieza(memoria, { ...gpu, id: 40, category: 'storage' })

    expect(actualizarCantidad(memoria, 40, 0)[0]?.quantity).toBe(1)
    expect(actualizarCantidad(memoria, 40, 32768)[0]?.quantity).toBe(1)
    expect(actualizarCantidad(memoria, 40, 32767)[0]?.quantity).toBe(32767)
  })

  test('descarta cantidades locales que el API no acepta', () => {
    const memoria = almacen(JSON.stringify([
      { id: 50, category: 'storage', brand: 'X', name: 'SSD', quantity: 32768 },
      { id: 51, category: 'cpu', brand: 'X', name: 'CPU', quantity: 2 },
    ]))

    expect(leerPiezas(memoria)).toEqual([])
  })

  test('la ficha explica que almacenamiento se acumula', () => {
    expect(textoAgregarPieza('storage')).toContain('se suma a las unidades')
    expect(textoAgregarPieza('cpu')).toContain('reemplaza')
  })

  test('quitar elimina solo la pieza solicitada', () => {
    const memoria = almacen()
    agregarPieza(memoria, cpu)
    agregarPieza(memoria, gpu)

    expect(quitarPieza(memoria, 7).map((pieza) => pieza.id)).toEqual([9])
  })

  test('reemplaza una unidad de almacenamiento sin tocar las demás', () => {
    const memoria = almacen()
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 40, name: 'SSD A' })
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 41, name: 'SSD B' })

    const piezas = reemplazarPieza(memoria, 40, {
      ...gpu,
      category: 'storage',
      id: 42,
      name: 'SSD C',
      model_key: 'ssd_m2_nvme',
    })

    expect(piezas.map(({ id, name }) => [id, name])).toEqual([
      [42, 'SSD C'],
      [41, 'SSD B'],
    ])
    expect(piezas[0]?.model_key).toBe('ssd_m2_nvme')
  })

  test('reemplazar conserva la cantidad de la unidad reemplazada', () => {
    const memoria = almacen()
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 40, name: 'SSD A' })
    actualizarCantidad(memoria, 40, 3)

    const piezas = reemplazarPieza(memoria, 40, {
      ...gpu,
      category: 'storage',
      id: 41,
      name: 'SSD B',
    })

    expect(piezas.map(({ id, quantity }) => [id, quantity])).toEqual([[41, 3]])
  })

  test('reemplazar una pieza que ya no existe la agrega', () => {
    const memoria = almacen()

    const piezas = reemplazarPieza(memoria, 99, gpu)

    expect(piezas.map(({ id }) => id)).toEqual([9])
  })

  test('reemplazar por un modelo ya presente suma sus cantidades', () => {
    const memoria = almacen()
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 40, name: 'SSD A' })
    agregarPieza(memoria, { ...gpu, category: 'storage', id: 41, name: 'SSD B' })
    actualizarCantidad(memoria, 40, 2)

    const piezas = reemplazarPieza(memoria, 40, {
      ...gpu,
      category: 'storage',
      id: 41,
      name: 'SSD B',
    })

    expect(piezas.map(({ id, quantity }) => [id, quantity])).toEqual([[41, 3]])
  })
})
