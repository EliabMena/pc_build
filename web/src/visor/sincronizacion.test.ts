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
  type EscenaSincronizable,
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
  recuperaciones: () => number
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
  let recuperaciones = 0
  const avisos: AvisosSincronizacion = {
    alFallar: () => {
      fallos += 1
    },
    alRecuperar: () => {
      recuperaciones += 1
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
    recuperaciones: () => recuperaciones,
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

  test('un fallo de un lote obsoleto no desactiva el visor y recupera las vigentes', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CASO])

    // La CPU ya no está seleccionada cuando falla el lote que la pedía.
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()

    expect(b.fallos()).toBe(0)
    // Un error obsoleto tampoco anuncia una recuperación: nunca hubo fallo.
    expect(b.recuperaciones()).toBe(0)
    // El gabinete sigue en camino: no se duplica su petición.
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)

    // Al terminar la petición pendiente, el lote fallido recupera el gabinete.
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)

    b.cargador.resolver('case_midtower')
    await asentarCargas()

    expect(b.fallos()).toBe(0)
    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
    expect(enGrupo(b.grupo, CASO)).toHaveLength(1)
    // La respuesta vieja se libera una vez; el modelo montado es el nuevo.
    expect(b.liberados.filter((objeto) => objeto.name === 'case_midtower')).toHaveLength(1)
    expect(new Set(b.liberados).size).toBe(b.liberados.length)
  })

  test('un fallo de una pieza que sigue en el objetivo se avisa una sola vez', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()

    expect(b.fallos()).toBe(1)
    expect(b.recuperaciones()).toBe(0)

    // No reintenta la pieza fallida ni las demás del lote: evita bucles.
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)
    expect(b.montaje.presentes().size).toBe(0)
    expect(b.liberados.filter((objeto) => objeto.name === 'case_midtower')).toHaveLength(1)
  })

  test('quitar la pieza que falló recupera las cargas que quedaron pendientes', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()
    expect(b.fallos()).toBe(1)

    b.sincronizar([CASO])
    // El gabinete todavía está en camino: no se duplica su petición.
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)
    expect(b.recuperaciones()).toBe(1)

    // La respuesta pendiente llega tarde y se descarta; recién ahí se repite.
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)

    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
    expect(b.montaje.presentes().has(ID_CPU)).toBe(false)
    expect(b.fallos()).toBe(1)
    // Quitar la pieza fallida convierte el fallo en recuperación una sola vez.
    expect(b.recuperaciones()).toBe(1)
  })

  test('un cambio rápido de objetivo vuelve vigente el fallo de la pieza readmitida', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CASO])
    b.sincronizar([CASO, CPU])

    b.cargador.rechazar('cpu_amd')
    await asentarCargas()

    expect(b.fallos()).toBe(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)
  })

  test('la recuperación no entra en bucle si la pieza vigente también falla', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CASO])

    b.cargador.rechazar('cpu_amd')
    await asentarCargas()
    expect(b.fallos()).toBe(0)
    // El gabinete sigue pendiente: se espera a que termine antes de repetirlo.
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)

    // La petición pendiente termina descartada y se reintenta una sola vez.
    b.cargador.rechazar('case_midtower')
    await asentarCargas()
    expect(b.fallos()).toBe(0)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)

    b.cargador.rechazar('case_midtower')
    await asentarCargas()
    expect(b.fallos()).toBe(1)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)
    expect(b.montaje.presentes().size).toBe(0)
  })

  test('un fallo real de carga no desmonta la escena y se recupera al quitar la pieza', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.resolver('case_midtower')
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()

    expect(b.fallos()).toBe(1)
    expect(b.recuperaciones()).toBe(0)

    // Cambios que mantienen la pieza fallida: el fallo sigue vigente y no se
    // reintenta la carga ni se repite el aviso.
    b.sincronizar([CASO, CPU])
    b.sincronizar([CASO, CPU], false)
    await asentarCargas()
    expect(b.fallos()).toBe(1)
    expect(b.recuperaciones()).toBe(0)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)

    // Quitar la pieza fallida recupera el visor y vuelve a pedir lo pendiente.
    b.sincronizar([CASO])
    expect(b.recuperaciones()).toBe(1)
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    asentarMontaje(b.montaje)
    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)

    // La recuperación se avisa una sola vez, no en cada sincronización.
    b.sincronizar([CASO])
    expect(b.recuperaciones()).toBe(1)
  })

  test('volver a agregar la pieza fallida hace un solo intento nuevo', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()
    expect(b.fallos()).toBe(1)

    b.sincronizar([CASO])
    expect(b.recuperaciones()).toBe(1)
    // El gabinete sigue pendiente y no se duplica al recuperar.
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)
    b.cargador.resolver('case_midtower')
    await asentarCargas()

    // Al volver la pieza se permite un intento nuevo, no un bucle.
    b.sincronizar([CASO, CPU])
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()
    expect(b.fallos()).toBe(2)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)

    b.sincronizar([CASO, CPU])
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)
  })
})

describe('fallo con peticiones pendientes (4.4)', () => {
  test('un fallo obsoleto no duplica la petición pendiente y la recupera al terminar', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CPU])

    // El gabinete sale del objetivo y su petición falla mientras la CPU sigue
    // en camino: la CPU no debe volver a pedirse antes de terminar.
    b.cargador.rechazar('case_midtower')
    await asentarCargas()
    expect(b.fallos()).toBe(0)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)

    // La respuesta pendiente del lote fallido se descarta y recién ahí se
    // repite una sola vez la pieza vigente.
    b.cargador.resolver('cpu_amd')
    await asentarCargas()
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)

    b.cargador.resolver('cpu_amd')
    await asentarCargas()
    expect(b.montaje.presentes().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    // El modelo tardío se libera una vez; no queda ningún recurso filtrado.
    expect(b.liberados.filter((objeto) => objeto.name === 'cpu_amd')).toHaveLength(1)
    expect(new Set(b.liberados).size).toBe(b.liberados.length)
  })

  test('cambiar el objetivo mientras queda una petición pendiente no duplica cargas', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CPU])
    b.cargador.rechazar('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)

    // Vuelve el gabinete: se pide una vez y la CPU pendiente no se duplica.
    b.sincronizar([CASO, CPU])
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)

    b.cargador.resolver('cpu_amd')
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    b.cargador.resolver('case_midtower')
    b.cargador.resolver('cpu_amd')
    await asentarCargas()

    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)
    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
    expect(b.montaje.presentes().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CASO)).toHaveLength(1)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
  })

  test('desmontar con una petición pendiente no relanza cargas y limpia la respuesta tardía', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.sincronizar([CPU])
    b.cargador.rechazar('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)

    b.sincronizacion.desmontar()
    b.cargador.resolver('cpu_amd')
    await asentarCargas()

    // El modelo tardío se libera y no se inicia ninguna carga nueva.
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(1)
    expect(b.liberados.filter((objeto) => objeto.name === 'cpu_amd')).toHaveLength(1)
    expect(b.montaje.presentes().size).toBe(0)
  })

  test('un fallo vigente espera a la petición pendiente sin reintentarla', async () => {
    const b = banco()
    b.sincronizar([CASO, CPU])
    b.cargador.rechazar('cpu_amd')
    await asentarCargas()
    expect(b.fallos()).toBe(1)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)

    // El gabinete tardío se descarta, pero el fallo vigente impide reintentos.
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.cargador.porClave('case_midtower')).toHaveLength(1)
    expect(b.liberados.filter((objeto) => objeto.name === 'case_midtower')).toHaveLength(1)

    // Al quitar la pieza fallida se recupera y se pide el gabinete una vez más.
    b.sincronizar([CASO])
    expect(b.recuperaciones()).toBe(1)
    expect(b.cargador.porClave('case_midtower')).toHaveLength(2)
    b.cargador.resolver('case_midtower')
    await asentarCargas()
    expect(b.montaje.presentes().has(ID_CASO)).toBe(true)
  })

  test('una identidad repetida en el lote no se suelta hasta terminar su última petición', async () => {
    const b = banco()
    // Objetivo con la CPU repetida: el lote lleva tres peticiones, dos de la
    // misma identidad. Cada una es un recurso distinto en camino.
    b.sincronizar([GPU, CPU, CPU])
    expect(b.cargador.porClave('gpu_nvidia')).toHaveLength(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)

    // La GPU sale del objetivo y su petición falla: el fallo queda obsoleto.
    b.sincronizar([CPU, CPU])
    b.cargador.rechazar('gpu_nvidia')
    await asentarCargas()
    expect(b.fallos()).toBe(0)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)

    const [primera, segunda] = b.cargador.porClave('cpu_amd')
    primera.diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    // La segunda CPU sigue en camino: no se lanza ninguna petición nueva.
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)
    expect(b.montaje.presentes().size).toBe(0)

    segunda.diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    // Recién al terminar la última se recupera la pieza vigente, una sola vez.
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(3)
    b.cargador.porClave('cpu_amd')[2].diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()

    expect(b.montaje.presentes().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    // Los dos modelos descartados se liberan una sola vez cada uno.
    const liberadosCpu = b.liberados.filter((objeto) => objeto.name === 'cpu_amd')
    expect(liberadosCpu).toHaveLength(2)
    expect(new Set(b.liberados).size).toBe(b.liberados.length)
  })

  test('un fallo vigente con identidad repetida no reintenta antes de recuperar', async () => {
    const b = banco()
    b.sincronizar([GPU, CPU, CPU])
    b.cargador.rechazar('gpu_nvidia')
    await asentarCargas()
    expect(b.fallos()).toBe(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)

    const [primera, segunda] = b.cargador.porClave('cpu_amd')
    primera.diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)

    segunda.diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    // El fallo sigue vigente: descarta ambas respuestas sin reintentar.
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)
    expect(b.montaje.presentes().size).toBe(0)
    expect(b.liberados.filter((objeto) => objeto.name === 'cpu_amd')).toHaveLength(2)

    // Al quitar la GPU el fallo deja de estar vigente y la CPU se recupera.
    b.sincronizar([CPU])
    expect(b.recuperaciones()).toBe(1)
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(3)
    b.cargador.porClave('cpu_amd')[2].diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    expect(b.montaje.presentes().has(ID_CPU)).toBe(true)
    expect(enGrupo(b.grupo, CPU)).toHaveLength(1)
    expect(new Set(b.liberados).size).toBe(b.liberados.length)
  })

  test('desmontar con una identidad repetida pendiente libera todo sin relanzar', async () => {
    const b = banco()
    b.sincronizar([GPU, CPU, CPU])
    b.sincronizar([CPU, CPU])
    b.cargador.rechazar('gpu_nvidia')
    await asentarCargas()
    expect(b.fallos()).toBe(0)

    b.cargador.porClave('cpu_amd')[0].diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    b.sincronizacion.desmontar()

    b.cargador.porClave('cpu_amd')[1].diferida.resolver(modeloDe('cpu_amd'))
    await asentarCargas()
    expect(b.cargador.porClave('cpu_amd')).toHaveLength(2)
    expect(b.cargador.porClave('gpu_nvidia')).toHaveLength(1)
    expect(b.liberados.filter((objeto) => objeto.name === 'cpu_amd')).toHaveLength(2)
    expect(b.montaje.presentes().size).toBe(0)
  })
})

describe('último objetivo y datos vigentes (4.5)', () => {
  const GPU_ID: PiezaEnVisor = { ...GPU, componenteId: 7 }
  const GPU_MEDIDA: PiezaEnVisor = {
    ...GPU_ID,
    dimensiones: { gpuLengthMm: 400 },
    resaltado: true,
    excesoGpuMm: 25,
  }

  const conMedidaNominal = (clave: ClaveModelo): THREE.Object3D => {
    const modelo = modeloDe(clave)
    modelo.userData.length_mm = 320
    return modelo
  }

  test('una carga tardía monta los datos del último objetivo, no los capturados', async () => {
    const b = banco({ animaciones: false, modelo: conMedidaNominal })
    b.sincronizar([GPU_ID], false)
    b.sincronizar([GPU_MEDIDA], false)
    expect(b.cargador.porClave('gpu_nvidia')).toHaveLength(1)

    b.cargador.resolver('gpu_nvidia')
    await asentarCargas()

    const montada = enGrupo(b.grupo, GPU)[0]
    expect(montada).toBeDefined()
    expect(montada!.userData.visor_componente_id).toBe(7)
    expect(montada!.scale.x).toBeCloseTo(400 / 320, 6)
    expect(montada!.getObjectByName('resaltado_incompatible')).toBeDefined()
    expect(montada!.position.x).toBeCloseTo(-2.6, 6)
    expect(b.cargador.porClave('gpu_nvidia')).toHaveLength(1)
  })

  test('un informe nuevo actualiza la pieza montada sin pedir el modelo otra vez', async () => {
    const b = banco({ animaciones: false, modelo: conMedidaNominal })
    b.sincronizar([GPU_ID], false)
    b.cargador.resolver('gpu_nvidia')
    await asentarCargas()
    const montada = enGrupo(b.grupo, GPU)[0]
    expect(montada).toBeDefined()

    b.sincronizar([GPU_MEDIDA], false)
    expect(b.cargador.porClave('gpu_nvidia')).toHaveLength(1)
    expect(enGrupo(b.grupo, GPU)[0]).toBe(montada)
    expect(montada!.scale.x).toBeCloseTo(400 / 320, 6)
    expect(montada!.getObjectByName('resaltado_incompatible')).toBeDefined()
  })

  test('cambiar de producto en el mismo anclaje retira el viejo y pide el nuevo', async () => {
    const b = banco({ animaciones: false })
    const segunda: PiezaEnVisor = { ...GPU_ID, componenteId: 8 }
    b.sincronizar([GPU_ID], false)
    b.cargador.resolver('gpu_nvidia')
    await asentarCargas()
    const viejo = enGrupo(b.grupo, GPU)[0]
    expect(viejo).toBeDefined()
    expect(viejo!.userData.visor_componente_id).toBe(7)

    b.sincronizar([segunda], false)
    expect(b.cargador.porClave('gpu_nvidia')).toHaveLength(2)
    expect(enGrupo(b.grupo, GPU)).toHaveLength(0)
    expect(b.liberados.filter((objeto) => objeto === viejo)).toHaveLength(1)

    b.cargador.porClave('gpu_nvidia')[1]!.diferida.resolver(modeloDe('gpu_nvidia'))
    await asentarCargas()
    const nuevo = enGrupo(b.grupo, GPU)[0]
    expect(nuevo).toBeDefined()
    expect(nuevo).not.toBe(viejo)
    expect(nuevo!.userData.visor_componente_id).toBe(8)
    expect(enGrupo(b.grupo, GPU)).toHaveLength(1)
  })
})

describe('RAM progresiva sin inventar módulos (4.4)', () => {
  test('sin módulos no pide RAM; cuando la vista previa los declara monta exactamente esos', async () => {
    const b = banco()
    const base = [CASO, PLACA, CPU]
    b.sincronizar(base)
    b.cargador.resolver('case_midtower')
    b.cargador.resolver('mobo_asus')
    b.cargador.resolver('cpu_amd')
    await asentarCargas()

    expect(b.cargador.porClave('ram_rgb')).toHaveLength(0)
    expect(b.montaje.presentes().size).toBe(3)

    const ram = [
      pieza('memory', { tipo: 'ram', ranura: 1 }, 'ram_rgb'),
      pieza('memory', { tipo: 'ram', ranura: 3 }, 'ram_rgb'),
    ]
    b.sincronizar([...base, ...ram])

    // La cantidad sale de los módulos declarados por la API, no de los kits.
    expect(b.cargador.porClave('ram_rgb')).toHaveLength(2)
    b.cargador.resolver('ram_rgb')
    await asentarCargas()

    expect(b.montaje.presentes().size).toBe(5)
    const modulos = b.grupo.children.filter((hijo) => hijo.name === 'ram_rgb')
    expect(modulos).toHaveLength(2)
    // Dos módulos distintos en sus ranuras, no uno duplicado ni apilado.
    expect(modulos[0]!.position.x).not.toBe(modulos[1]!.position.x)
  })
})

describe('resumen al asentarse (4.4)', () => {
  test('republica el conteo cuando la escena se asienta con una retenida admitida', () => {
    const idCaso = identificadorPieza(CASO)
    let asentado: () => void = () => {}
    let conteo: ResultadoMontaje = {
      bahias: { total: 1, colocadas: 0, sinColocar: 1 },
      tarjetas: { total: 0, colocadas: 0, sinColocar: 0 },
      admitidas: new Set(),
      rechazadas: new Set([idCaso]),
    }
    const escena: EscenaSincronizable = {
      retirar: () => {},
      agregar: () => {},
      configurarAnimaciones: () => {},
      presentes: () => new Set(),
      enEscena: () => new Set([idCaso]),
      resumen: () => conteo,
      suscribirAsentado: (oyente) => {
        asentado = oyente
        return () => {
          asentado = () => {}
        }
      },
    }
    const sincronizacion = crearSincronizacion({
      escena,
      cargar: () => new Promise(() => {}),
      liberar: () => {},
    })
    const unidades: (ResultadoMontaje | null)[] = []
    sincronizacion.sincronizar([CASO], true, {
      alFallar: () => {},
      alRecuperar: () => {},
      alUnidades: (valor) => unidades.push(valor),
    })
    expect(unidades.at(-1)?.bahias).toEqual({ total: 1, colocadas: 0, sinColocar: 1 })

    // La conciliación interna del montaje admite la retenida al asentarse y
    // avisa; el visor debe publicar el resumen nuevo, no el del último lote.
    conteo = {
      bahias: { total: 1, colocadas: 1, sinColocar: 0 },
      tarjetas: { total: 0, colocadas: 0, sinColocar: 0 },
      admitidas: new Set([idCaso]),
      rechazadas: new Set(),
    }
    asentado()
    expect(unidades.at(-1)?.bahias).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })
  })
})
