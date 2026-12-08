import { describe, expect, test } from 'bun:test'
import type { Object3D } from 'three'
import { cargarModelos, type ModeloCargado } from './carga'
import { piezasEnVisor } from './configuracion'
import type { ClaveModelo } from './registro'

/** Modelo falso: la carga y la liberación no necesitan three ni el DOM. */
function modelo(nombre: string): Object3D {
  return { name: nombre } as unknown as Object3D
}

interface Diferida<T> {
  promesa: Promise<T>
  resolver: (valor: T) => void
  rechazar: (error: unknown) => void
}

function diferida<T>(): Diferida<T> {
  let resolver: (valor: T) => void = () => {}
  let rechazar: (error: unknown) => void = () => {}
  const promesa = new Promise<T>((resolverPromesa, rechazarPromesa) => {
    resolver = resolverPromesa
    rechazar = rechazarPromesa
  })
  return { promesa, resolver, rechazar }
}

/** Cargador que deja cada petición pendiente hasta que la prueba la resuelve. */
function cargadorControlado() {
  const llamadas: { clave: ClaveModelo; diferida: Diferida<Object3D> }[] = []
  const cargar = (clave: ClaveModelo): Promise<Object3D> => {
    const pendiente = diferida<Object3D>()
    llamadas.push({ clave, diferida: pendiente })
    return pendiente.promesa
  }
  const resolverTodas = () => {
    llamadas.forEach((llamada, indice) => {
      llamada.diferida.resolver(modelo(`${llamada.clave}_${indice}`))
    })
  }
  return { cargar, llamadas, resolverTodas }
}

/** Deja correr las microrrespuestas pendientes del cargador. */
function asentar(): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, 0))
}

const PC = piezasEnVisor([
  { category: 'case', quantity: 1, model_key: 'case_midtower' },
  { category: 'motherboard', quantity: 1, model_key: 'mobo_asus' },
  { category: 'cpu', quantity: 1, model_key: 'cpu_amd' },
])

const PC_CON_RAM = piezasEnVisor([
  { category: 'case', quantity: 1, model_key: 'case_midtower' },
  { category: 'motherboard', quantity: 1, model_key: 'mobo_asus' },
  { category: 'memory', quantity: 1, modules: 2, model_key: 'ram_rgb' },
])

function espia() {
  const liberados: Object3D[] = []
  const montados: (readonly ModeloCargado[])[] = []
  let fallos = 0
  return {
    liberados,
    montados,
    fallos: () => fallos,
    liberar: (objeto: Object3D) => {
      liberados.push(objeto)
    },
    montar: (cargados: readonly ModeloCargado[]) => {
      montados.push(cargados)
    },
    alFallar: () => {
      fallos += 1
    },
  }
}

describe('carga de modelos del visor (4.3)', () => {
  test('monta los modelos solo cuando cargan todas las piezas', async () => {
    const refresco = cargadorControlado()
    const registro = espia()
    cargarModelos({ piezas: PC, ...refresco, ...registro })

    expect(registro.montados).toHaveLength(0)
    refresco.resolverTodas()
    await asentar()

    expect(registro.montados).toHaveLength(1)
    expect(registro.montados[0]).toHaveLength(PC.length)
    expect(registro.liberados).toHaveLength(0)
    expect(registro.fallos()).toBe(0)
  })

  test('si una pieza falla, libera las ya cargadas y avisa una vez', async () => {
    const refresco = cargadorControlado()
    const registro = espia()
    cargarModelos({ piezas: PC, ...refresco, ...registro })

    refresco.llamadas[0]?.diferida.resolver(modelo('gabinete'))
    refresco.llamadas[1]?.diferida.rechazar(new Error('modelo roto'))
    refresco.llamadas[2]?.diferida.resolver(modelo('cpu'))
    await asentar()

    expect(registro.montados).toHaveLength(0)
    expect(registro.fallos()).toBe(1)
    expect(registro.liberados.map((objeto) => objeto.name)).toEqual(['gabinete', 'cpu'])
    expect(new Set(registro.liberados).size).toBe(registro.liberados.length)
  })

  test('una carga tardía posterior al fallo se libera en cuanto llega', async () => {
    const refresco = cargadorControlado()
    const registro = espia()
    cargarModelos({ piezas: PC, ...refresco, ...registro })

    refresco.llamadas[0]?.diferida.rechazar(new Error('modelo roto'))
    await asentar()

    expect(registro.fallos()).toBe(1)
    expect(registro.montados).toHaveLength(0)
    expect(registro.liberados).toHaveLength(0)

    refresco.llamadas[1]?.diferida.resolver(modelo('placa'))
    refresco.llamadas[2]?.diferida.resolver(modelo('cpu'))
    await asentar()

    expect(registro.montados).toHaveLength(0)
    expect(registro.liberados.map((objeto) => objeto.name)).toEqual(['placa', 'cpu'])
  })

  test('cancelar libera lo cargado y lo que llega después, sin montar ni avisar', async () => {
    const refresco = cargadorControlado()
    const registro = espia()
    const carga = cargarModelos({ piezas: PC, ...refresco, ...registro })

    refresco.llamadas[0]?.diferida.resolver(modelo('gabinete'))
    carga.cancelar()
    await asentar()
    expect(registro.liberados.map((objeto) => objeto.name)).toEqual(['gabinete'])

    refresco.llamadas[1]?.diferida.resolver(modelo('placa'))
    refresco.llamadas[2]?.diferida.rechazar(new Error('tarde'))
    await asentar()

    expect(registro.montados).toHaveLength(0)
    expect(registro.fallos()).toBe(0)
    expect(registro.liberados.map((objeto) => objeto.name)).toEqual(['gabinete', 'placa'])
  })

  test('al llegar la vista previa se descarta la carga anterior y se monta con los módulos nuevos', async () => {
    const primera = cargadorControlado()
    const registro = espia()
    const cargaVieja = cargarModelos({ piezas: PC, ...primera, ...registro })

    primera.llamadas[0]?.diferida.resolver(modelo('gabinete_viejo'))
    await asentar()
    cargaVieja.cancelar()

    // Cancelar libera en el acto lo que ya estaba cargado.
    expect(registro.liberados.map((objeto) => objeto.name)).toEqual(['gabinete_viejo'])

    const segunda = cargadorControlado()
    cargarModelos({ piezas: PC_CON_RAM, ...segunda, ...registro })
    segunda.resolverTodas()
    await asentar()

    expect(registro.montados).toHaveLength(1)
    expect(registro.montados[0]).toHaveLength(4)
    expect(registro.fallos()).toBe(0)

    primera.llamadas[1]?.diferida.resolver(modelo('placa_tardia'))
    primera.llamadas[2]?.diferida.resolver(modelo('cpu_tardia'))
    await asentar()

    expect(registro.montados).toHaveLength(1)
    expect(registro.liberados.map((objeto) => objeto.name)).toEqual([
      'gabinete_viejo',
      'placa_tardia',
      'cpu_tardia',
    ])
  })

  test('cancelar después de montar no libera los modelos de la escena', async () => {
    const refresco = cargadorControlado()
    const registro = espia()
    const carga = cargarModelos({ piezas: PC, ...refresco, ...registro })

    refresco.resolverTodas()
    await asentar()
    carga.cancelar()
    await asentar()

    expect(registro.montados).toHaveLength(1)
    expect(registro.liberados).toHaveLength(0)
  })

  test('si montar falla, libera los modelos cargados y avisa', async () => {
    const refresco = cargadorControlado()
    const liberados: Object3D[] = []
    let fallos = 0
    cargarModelos({
      piezas: PC,
      cargar: refresco.cargar,
      liberar: (objeto) => {
        liberados.push(objeto)
      },
      montar: () => {
        throw new Error('sin WebGL')
      },
      alFallar: () => {
        fallos += 1
      },
    })

    refresco.resolverTodas()
    await asentar()

    expect(fallos).toBe(1)
    expect(liberados).toHaveLength(PC.length)
  })

  test('una configuración vacía se monta sin piezas ni fallos', async () => {
    const registro = espia()
    cargarModelos({
      piezas: [],
      cargar: () => Promise.reject(new Error('no debería cargarse')),
      ...registro,
    })
    await asentar()

    expect(registro.montados).toHaveLength(1)
    expect(registro.montados[0]).toHaveLength(0)
    expect(registro.fallos()).toBe(0)
    expect(registro.liberados).toHaveLength(0)
  })
})
