/**
 * Prueba de integración del ciclo real del visor (spec 4.4).
 *
 * Usa el montaje animado y la carga reales con modelos falsos y un cargador
 * asíncrono controlado por la prueba. Simula lo que hace el componente al
 * recibir cada configuración: conciliar el conjunto objetivo, las cargas en
 * curso y las salidas. Comprueba que no quedan modelos duplicados ni recursos
 * retenidos y que una pieza en escena no se vuelve a cargar.
 */
import { describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import type { Categoria } from '../lib/categories'
import type { Anclaje, PiezaEnVisor } from './configuracion'
import { identificadorPieza } from './configuracion'
import type { ResultadoMontaje } from './montaje'
import { crearMontajeAnimado, type MontajeAnimado } from './montaje-animado'
import type { ClaveModelo } from './registro'
import {
  crearSincronizacion,
  type AvisosSincronizacion,
  type Sincronizacion,
} from './sincronizacion'

function pieza(
  categoria: Categoria,
  anclaje: Anclaje,
  clave: ClaveModelo,
): PiezaEnVisor {
  return { categoria, clave, anclaje }
}

const CASO = pieza('case', { tipo: 'gabinete' }, 'case_midtower')
const PLACA = pieza('motherboard', { tipo: 'placa' }, 'mobo_asus')
const CPU = pieza('cpu', { tipo: 'cpu' }, 'cpu_amd')
const GPU = pieza('gpu', { tipo: 'gpu' }, 'gpu_nvidia')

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

/** Modelo falso con una caja medible por el montaje. */
function modeloDe(clave: string): THREE.Group {
  const modelo = new THREE.Group()
  modelo.name = clave
  modelo.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial()))
  return modelo
}

interface Llamada {
  clave: ClaveModelo
  diferida: Diferida<THREE.Object3D>
}

/** Cargador asíncrono que solo resuelve cuando la prueba lo pide. */
function cargadorControlado(crear: (clave: ClaveModelo) => THREE.Object3D = modeloDe) {
  const llamadas: Llamada[] = []
  const cargar = (clave: ClaveModelo): Promise<THREE.Object3D> => {
    const pendiente = diferida<THREE.Object3D>()
    llamadas.push({ clave, diferida: pendiente })
    return pendiente.promesa
  }
  const porClave = (clave: ClaveModelo) =>
    llamadas.filter((llamada) => llamada.clave === clave)
  const resolver = (clave: ClaveModelo) => {
    for (const llamada of porClave(clave)) {
      llamada.diferida.resolver(crear(clave))
    }
  }
  const rechazar = (clave: ClaveModelo) => {
    for (const llamada of porClave(clave)) {
      llamada.diferida.rechazar(new Error(`modelo roto: ${clave}`))
    }
  }
  return { cargar, llamadas, porClave, resolver, rechazar }
}

/** Unidad SATA sintética con una huella concreta sobre la cubierta. */
function unidadDe(
  nombre: string,
  ancho: number,
  fondo: number,
): THREE.Group {
  const modelo = new THREE.Group()
  modelo.name = nombre
  modelo.add(
    new THREE.Mesh(new THREE.BoxGeometry(ancho, 1, fondo), new THREE.MeshBasicMaterial()),
  )
  return modelo
}

/** Deja correr las respuestas pendientes de las cargas. */
function asentarCargas(): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, 0))
}

interface Banco {
  grupo: THREE.Group
  montaje: MontajeAnimado
  sincronizacion: Sincronizacion
  cargador: ReturnType<typeof cargadorControlado>
  liberados: THREE.Object3D[]
  unidades: (ResultadoMontaje | null)[]
  fallos: () => number
  sincronizar: (objetivo: readonly PiezaEnVisor[], animaciones?: boolean) => void
}

function banco(
  opciones: { animaciones?: boolean; modelo?: (clave: ClaveModelo) => THREE.Object3D } = {},
): Banco {
  const grupo = new THREE.Group()
  const liberados: THREE.Object3D[] = []
  const cargador = cargadorControlado(opciones.modelo)
  const montaje = crearMontajeAnimado({
    grupo,
    liberar: (objeto) => liberados.push(objeto),
    animaciones: opciones.animaciones,
  })
  const sincronizacion = crearSincronizacion({
    escena: montaje,
    cargar: cargador.cargar,
    liberar: (objeto) => liberados.push(objeto),
  })
  const unidades: (ResultadoMontaje | null)[] = []
  let fallos = 0
  const avisos: AvisosSincronizacion = {
    alFallar: () => {
      fallos += 1
    },
    alUnidades: (conteo) => unidades.push(conteo),
  }
  const sincronizar = (objetivo: readonly PiezaEnVisor[], animaciones = true) => {
    sincronizacion.sincronizar(objetivo, animaciones, avisos)
  }
  return {
    grupo,
    montaje,
    sincronizacion,
    cargador,
    liberados,
    unidades,
    fallos: () => fallos,
    sincronizar,
  }
}

/** Modelos de una pieza que siguen colgados del grupo. */
function enGrupo(grupo: THREE.Group, piezaEnVisor: PiezaEnVisor): THREE.Object3D[] {
  const modelo = grupo.children.filter((hijo) => hijo.name === piezaEnVisor.clave)
  return modelo
}

/** Avanza hasta que no quede ninguna transición. */
function asentarMontaje(montaje: MontajeAnimado): void {
  for (let paso = 0; paso < 20; paso += 1) {
    if (!montaje.actualizar(0.1)) {
      return
    }
  }
  throw new Error('el montaje no terminó sus animaciones')
}

const ID_CPU = identificadorPieza(CPU)
const ID_CASO = identificadorPieza(CASO)

describe('ciclo real del visor: altas, bajas y carga asíncrona (4.4)', () => {
  test('agregar y quitar monta una sola vez, anima la salida y no filtra recursos', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    expect(b.cargador.llamadas.map((llamada) => llamada.clave).sort()).toEqual([
      'case_midtower',
      'cpu_amd',
    ])

    b.cargador.resolver('case_midtower')
    b.cargador.resolver('cpu_amd')
    await asentarCargas()
    expect(b.montaje.presentes().size).toBe(2)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)

    asentarMontaje(b.montaje)
    const cpuMontada = enGrupo(b.grupo, CPU)[0]
    expect(cpuMontada).toBeDefined()

    b.sincronizar([CASO])
    expect(b.montaje.presentes().has(ID_CPU)).toBe(false)
    expect(b.montaje.enEscena().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    b.montaje.actualizar(0.05)
    expect(b.liberados).not.toContain(cpuMontada)

    asentarMontaje(b.montaje)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(0)
    expect(b.liberados.filter((objeto) => objeto === cpuMontada)).toHaveLength(1)
  })

  test('alta-baja-alta durante la salida no vuelve a cargar ni duplica la pieza', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.resolver('case_midtower')
    b.cargador.resolver('cpu_amd')
    await asentarCargas()
    asentarMontaje(b.montaje)
    const cpuMontada = enGrupo(b.grupo, CPU)[0]
    expect(cpuMontada).toBeDefined()

    b.sincronizar([CASO])
    b.montaje.actualizar(0.05)
    expect(b.montaje.enEscena().has(ID_CPU)).toBe(true)

    // Vuelve antes de terminar la salida: se reincorpora el mismo modelo.
    b.sincronizar([CASO, CPU])
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)
    expect(b.montaje.presentes().has(ID_CPU)).toBe(true)
    expect(b.montaje.enEscena().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    expect(enGrupo(b.grupo, CPU)[0]).toBe(cpuMontada)

    asentarMontaje(b.montaje)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    expect(b.liberados).not.toContain(cpuMontada)
  })

  test('desactivar animaciones con una pieza de vuelta no la recarga: la asienta', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.resolver('case_midtower')
    b.cargador.resolver('cpu_amd')
    await asentarCargas()
    asentarMontaje(b.montaje)
    const cpuMontada = enGrupo(b.grupo, CPU)[0]
    expect(cpuMontada).toBeDefined()

    b.sincronizar([CASO])
    b.montaje.actualizar(0.05)

    // La configuración vuelve con la CPU y las animaciones se apagan en el
    // mismo cambio: la pieza todavía está en escena y no debe pedirse otra vez.
    b.sincronizar([CASO, CPU], false)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)
    expect(b.montaje.presentes().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    expect(enGrupo(b.grupo, CPU)[0]).toBe(cpuMontada)
    expect(cpuMontada.position.z).toBeCloseTo(0.42, 6)
    expect(b.montaje.actualizar(0.1)).toBe(false)
    expect(b.liberados).not.toContain(cpuMontada)
  })

  test('quitar una pieza mientras carga libera el modelo al llegar, sin montarlo', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CASO])
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)

    b.cargador.resolver('case_midtower')
    b.cargador.resolver('cpu_amd')
    await asentarCargas()

    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
    expect(b.montaje.presentes().has(ID_CPU)).toBe(false)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(0)
    const liberadosCpu = b.liberados.filter((objeto) => objeto.name === 'cpu_amd')
    expect(liberadosCpu).toHaveLength(1)
  })

  test('alta-baja-alta antes de resolver la carga hace una sola petición', async () => {
    const b = banco()
    b.sincronizar([CASO])
    b.sincronizar([])
    b.sincronizar([CASO])
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)

    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(enGrupo(b.grupo, CASO)).toHaveLength(1)
    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
    expect(b.liberados).toHaveLength(0)
  })

  test('con animaciones desactivadas el ciclo completo no deja modelos ni recursos', async () => {
    const b = banco({ animaciones: false })
    b.sincronizar([CASO, PLACA, CPU, GPU], false)
    b.cargador.resolver('case_midtower')
    b.cargador.resolver('mobo_asus')
    b.cargador.resolver('cpu_amd')
    b.cargador.resolver('gpu_nvidia')
    await asentarCargas()

    expect(b.montaje.presentes().size).toBe(4)
    expect(b.montaje.actualizar(0.1)).toBe(false)
    for (const piezaEnVisor of [CASO, PLACA, CPU, GPU]) {
      expect(b.montaje.presentes().has(identificadorPieza(piezaEnVisor))).toBe(true)
      expect(enGrupo(b.grupo, piezaEnVisor)).toHaveLength(1)
    }

    b.sincronizar([CASO], false)
    asentarMontaje(b.montaje)
    for (const piezaEnVisor of [PLACA, CPU, GPU]) {
      expect(b.montaje.presentes().has(identificadorPieza(piezaEnVisor))).toBe(false)
      expect(enGrupo(b.grupo, piezaEnVisor)).toHaveLength(0)
      const modelos = b.liberados.filter((objeto) => objeto.name === piezaEnVisor.clave)
      expect(modelos).toHaveLength(1)
    }
    expect(b.liberados.filter((objeto) => objeto.name === 'case_midtower')).toHaveLength(0)

    b.sincronizacion.desmontar()
    b.montaje.desmontar()
    expect(b.liberados.filter((objeto) => objeto.name === 'case_midtower')).toHaveLength(1)
  })

  test('si una carga falla avisa una sola vez y libera lo que quedaba retenido', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.resolver('case_midtower')
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()

    expect(b.fallos()).toBe(1)
    expect(b.montaje.presentes().size).toBe(0)
    expect(b.liberados.filter((objeto) => objeto.name === 'case_midtower')).toHaveLength(1)
  })

  test('no anuncia un conteo parcial mientras falta cargar y distingue la rechazada', async () => {
    const chica = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')
    const grande = pieza('storage', { tipo: 'sata', indice: 1 }, 'hdd_35')
    const b = banco({
      modelo: (clave) =>
        clave === 'hdd_35' ? unidadDe('hdd_35', 36, 18) : unidadDe('ssd_sata_25', 8, 8),
    })
    const idChica = identificadorPieza(chica)
    const idGrande = identificadorPieza(grande)

    // La grande ya está montada y la chica todavía no llegó.
    b.sincronizar([grande])
    b.cargador.resolver('hdd_35')
    await asentarCargas()
    asentarMontaje(b.montaje)
    expect(b.unidades.at(-1)?.bahias).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })

    b.sincronizar([chica, grande])
    // Mientras la chica carga no se anuncia «1 de 2»: todavía no se sabe.
    expect(b.unidades.at(-1)).toBeNull()

    b.cargador.resolver('ssd_sata_25')
    await asentarCargas()
    expect(b.cargador.porClave('ssd_sata_25')).toHaveLength(1)
    // Ya cargada pero sin sitio: se informa como rechazada, no como pendiente.
    expect(b.unidades.at(-1)?.bahias).toEqual({ total: 2, colocadas: 1, sinColocar: 1 })
    expect(b.montaje.presentes().has(idChica)).toBe(false)
    expect(b.montaje.presentes().has(idGrande)).toBe(true)

    // Al quitar la grande, la chica retenida ocupa el sitio sin pedirse de nuevo
    // y el aviso pasa a estar completo, también al terminar la salida.
    b.sincronizar([chica])
    expect(b.unidades.at(-1)?.bahias).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })
    asentarMontaje(b.montaje)
    expect(b.cargador.porClave('ssd_sata_25')).toHaveLength(1)
    expect(b.montaje.presentes().has(idChica)).toBe(true)
    expect(b.montaje.presentes().has(idGrande)).toBe(false)
    expect(enGrupo(b.grupo, chica)).toHaveLength(1)
    expect(enGrupo(b.grupo, grande)).toHaveLength(0)
    expect(b.unidades.at(-1)?.bahias).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })
  })
})
