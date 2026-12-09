/**
 * Montaje animado del visor (spec 4.4).
 *
 * Mantiene una única escena y concilia las piezas contra el estado que entrega
 * el armador: las que entran bajan hasta su anclaje con una animación corta,
 * las que salen se retiran con la misma trayectoria al revés y las que ya
 * estaban conservan su sitio. También mueve la palanca del socket y los seguros
 * de la RAM mientras el CPU o los módulos entran o salen.
 *
 * Los cables se construyen con las posiciones reales de los conectores ya
 * montados y permanecen ocultos mientras hay una animación en curso. Se
 * reconstruyen al terminar, así una secuencia rápida de altas y bajas no deja
 * cables flotando ni piezas duplicadas: cada identidad tiene un solo modelo y
 * una sola transición.
 *
 * Sin dependencias del DOM ni de WebGL: se prueba con grupos de three.js y
 * modelos falsos.
 */
import * as THREE from 'three'
import type { ModeloCargado } from './carga'
import { identificadorPieza, type Anclaje, type PiezaEnVisor } from './configuracion'
import { montarPiezas, type ResultadoMontaje } from './montaje'

/** Duración de la entrada de una pieza, en segundos. */
export const DURACION_ENTRADA = 0.45

/** Duración de la salida de una pieza, en segundos. */
export const DURACION_SALIDA = 0.35

/** Duración del ajuste cuando otra pieza cambia la posición de una ya montada. */
export const DURACION_AJUSTE = 0.22

/** Ángulo de apertura de la palanca y la placa del socket, en radianes. */
const GIRO_PALANCA = 1.6
const GIRO_PLACA = 1.9

/** Ángulo de apertura de los seguros de cada ranura de RAM, en radianes. */
const GIRO_SEGURO = 0.5

/** Pose completa de una pieza dentro del grupo de montaje. */
interface Pose {
  posicion: THREE.Vector3
  quaternion: THREE.Quaternion
  escala: THREE.Vector3
}

/** Transición activa de una pieza. */
interface Tramo {
  id: string
  pieza: PiezaEnVisor
  objeto: THREE.Object3D
  desde: Pose
  hasta: Pose
  duracion: number
  transcurrido: number
  tipo: 'entrada' | 'salida' | 'ajuste'
  alTerminar?: () => void
}

/** Opciones del montaje animado. */
export interface OpcionesMontajeAnimado {
  grupo: THREE.Group
  /** Libera geometrías y materiales de un modelo descartado o retirado. */
  liberar: (objeto: THREE.Object3D) => void
  /** Construye los cables con las piezas colocadas (sin las que salen). */
  construirCables?: (cargados: readonly ModeloCargado[]) => THREE.Object3D | null
  /** `false` desactiva las animaciones (accesibilidad). */
  animaciones?: boolean
  /** Se llama después de colocar y antes de animar; sirve para encuadrar. */
  alColocar?: () => void
}

/** Control del montaje animado que usa el visor. */
export interface MontajeAnimado {
  /** Identidades de las piezas colocadas y fuera de animación de salida. */
  presentes: () => ReadonlySet<string>
  /**
   * Identidades con un modelo en el grupo: colocadas y en salida.
   *
   * Una pieza que está saliendo todavía ocupa la escena, así que no se debe
   * volver a cargar mientras su modelo exista.
   */
  enEscena: () => ReadonlySet<string>
  /** Retira las piezas que no estén en la configuración objetivo. */
  retirar: (objetivo: readonly PiezaEnVisor[]) => void
  /** Coloca e incorpora las piezas recién cargadas. */
  agregar: (cargados: readonly ModeloCargado[]) => void
  /** Avanza las animaciones; devuelve `true` si hay algo que redibujar. */
  actualizar: (dt: number) => boolean
  /** Activa o desactiva las animaciones; al desactivarlas, todo se asienta. */
  configurarAnimaciones: (activas: boolean) => void
  /** Conteo de unidades dibujadas respecto de la configuración objetivo. */
  resumen: (objetivo: readonly PiezaEnVisor[]) => ResultadoMontaje
  /** Libera todas las piezas y cables montados. */
  desmontar: () => void
}

/**
 * Trayectoria de entrada/salida de cada tipo de pieza, en el espacio del grupo.
 *
 * No son datos de piezas: solo marcan desde dónde entra la pieza al gabinete.
 * El CPU, la GPU, la RAM, el cooler y el M.2 entran desde el lateral del
 * vidrio (+Z); la unidad SATA sube desde la cubierta de la fuente (+Y). Las
 * piezas base (gabinete, placa y fuente) se colocan sin desplazamiento.
 */
export function desplazamientoDeMontaje(pieza: PiezaEnVisor): THREE.Vector3 {
  if (pieza.categoria === 'cpu') {
    return new THREE.Vector3(0, 0, 7)
  }
  if (pieza.categoria === 'cooler') {
    return new THREE.Vector3(0, 0, 12)
  }
  const anclaje: Anclaje = pieza.anclaje
  switch (anclaje.tipo) {
    case 'gpu':
      return new THREE.Vector3(0, 0, 12)
    case 'ram':
      return new THREE.Vector3(0, 0, 9)
    case 'm2':
      return new THREE.Vector3(0, 0, 5)
    case 'sata':
      return new THREE.Vector3(0, 6, 0)
    default:
      return new THREE.Vector3(0, 0, 0)
  }
}

/**
 * Crea el control de montaje animado sobre un grupo ya existente.
 *
 * El grupo puede estar trasladado (el visor lo centra): al construir los
 * cables se anula su transformación de forma temporal para que las posiciones
 * de mundo que calcula el paquete de modelos coincidan con las del grupo.
 */
export function crearMontajeAnimado(opciones: OpcionesMontajeAnimado): MontajeAnimado {
  const { grupo, liberar, construirCables } = opciones
  let animaciones = opciones.animaciones ?? true
  /** Piezas colocadas que no están saliendo. */
  const colocadas = new Map<string, ModeloCargado>()
  /** Piezas en animación de salida, todavía en el grupo. */
  const saliendo = new Map<string, ModeloCargado>()
  /** Una transición por identidad: nunca hay dos piezas del mismo id. */
  const tramos = new Map<string, Tramo>()
  const liberados = new WeakSet<THREE.Object3D>()
  let cables: THREE.Object3D | null = null
  let cablesPendientes = false

  const soltar = (objeto: THREE.Object3D) => {
    if (liberados.has(objeto)) {
      return
    }
    liberados.add(objeto)
    liberar(objeto)
  }

  const leerPose = (objeto: THREE.Object3D): Pose => ({
    posicion: objeto.position.clone(),
    quaternion: objeto.quaternion.clone(),
    escala: objeto.scale.clone(),
  })

  const escribirPose = (objeto: THREE.Object3D, pose: Pose) => {
    objeto.position.copy(pose.posicion)
    objeto.quaternion.copy(pose.quaternion)
    objeto.scale.copy(pose.escala)
  }

  const interpolar = (tramo: Tramo, avance: number) => {
    const t = suavizar(avance)
    tramo.objeto.position.lerpVectors(tramo.desde.posicion, tramo.hasta.posicion, t)
    tramo.objeto.quaternion.slerpQuaternions(
      tramo.desde.quaternion,
      tramo.hasta.quaternion,
      t,
    )
    tramo.objeto.scale.lerpVectors(tramo.desde.escala, tramo.hasta.escala, t)
    tramo.objeto.updateMatrixWorld(false)
  }

  const finalizar = (tramo: Tramo) => {
    escribirPose(tramo.objeto, tramo.hasta)
    tramo.objeto.updateMatrixWorld(false)
    if (tramos.get(tramo.id) === tramo) {
      tramos.delete(tramo.id)
    }
    tramo.alTerminar?.()
  }

  const programar = (tramo: Tramo) => {
    const duracion = animaciones ? tramo.duracion : 0
    tramo.duracion = duracion
    tramos.get(tramo.id)?.alTerminar?.()
    tramos.delete(tramo.id)
    if (duracion <= 0) {
      finalizar(tramo)
      return
    }
    // El objeto ya puede estar en su destino tras `montarPiezas`: se devuelve a
    // la pose inicial antes de dibujar para que el ajuste no salte.
    interpolar(tramo, 0)
    tramos.set(tramo.id, tramo)
  }

  /** Programa una salida; si ya había un tramo, lo reemplaza sin duplicar. */
  const programarSalida = (cargado: ModeloCargado) => {
    const id = identificadorPieza(cargado.pieza)
    const actual = leerPose(cargado.modelo)
    const desplazamiento = desplazamientoDeMontaje(cargado.pieza)
    const hasta: Pose = {
      posicion: actual.posicion.clone().add(desplazamiento),
      quaternion: actual.quaternion.clone(),
      escala: actual.escala.clone(),
    }
    tramos.delete(id)
    programar({
      id,
      pieza: cargado.pieza,
      objeto: cargado.modelo,
      desde: actual,
      hasta,
      duracion: DURACION_SALIDA,
      transcurrido: 0,
      tipo: 'salida',
      alTerminar: () => {
        grupo.remove(cargado.modelo)
        saliendo.delete(id)
        soltar(cargado.modelo)
      },
    })
  }

  const quitarCables = () => {
    if (cables !== null) {
      grupo.remove(cables)
      soltar(cables)
      cables = null
    }
  }

  const ocultarCables = () => {
    if (cables !== null) {
      cables.visible = false
    }
    cablesPendientes = true
  }

  /**
   * Construye los cables con el grupo en el origen.
   *
   * El paquete de modelos calcula sus rutas con posiciones de mundo y supone
   * el grupo sin transformar. Se anula la transformación solo durante la
   * construcción para que las rutas queden en el espacio del grupo.
   */
  const construirEnOrigen = (): THREE.Object3D | null => {
    if (construirCables === undefined) {
      return null
    }
    grupo.updateMatrixWorld(true)
    const posicion = grupo.position.clone()
    const quaternion = grupo.quaternion.clone()
    const escala = grupo.scale.clone()
    grupo.position.set(0, 0, 0)
    grupo.quaternion.identity()
    grupo.scale.set(1, 1, 1)
    grupo.updateMatrixWorld(true)
    try {
      return construirCables([...colocadas.values()])
    } finally {
      grupo.position.copy(posicion)
      grupo.quaternion.copy(quaternion)
      grupo.scale.copy(escala)
      grupo.updateMatrixWorld(true)
    }
  }

  const reconstruirCables = () => {
    quitarCables()
    cablesPendientes = false
    if (construirCables === undefined) {
      return
    }
    // Una pieza que está saliendo no aporta cables: su última posición ya no
    // representa la configuración y dejaría un cable colgando de la nada.
    const nuevo = construirEnOrigen()
    if (nuevo === null) {
      return
    }
    grupo.add(nuevo)
    cables = nuevo
    cables.visible = tramos.size === 0
  }

  const hayAnimacion = () => tramos.size > 0

  const actualizarMecanismos = () => {
    let abrirCpu = 0
    let abrirRam = 0
    for (const tramo of tramos.values()) {
      if (tramo.tipo === 'ajuste' || tramo.duracion <= 0) {
        continue
      }
      const avance = Math.min(1, tramo.transcurrido / tramo.duracion)
      const abierto = tramo.tipo === 'entrada' ? 1 - suavizar(avance) : suavizar(avance)
      if (tramo.pieza.categoria === 'cpu') {
        abrirCpu = Math.max(abrirCpu, abierto)
      } else if (tramo.pieza.categoria === 'memory') {
        abrirRam = Math.max(abrirRam, abierto)
      }
    }
    for (const cargado of [...colocadas.values(), ...saliendo.values()]) {
      if (cargado.pieza.categoria !== 'motherboard') {
        continue
      }
      const placa = cargado.modelo
      const placaCarga = placa.getObjectByName('socket_load_plate')
      if (placaCarga !== undefined) {
        placaCarga.rotation.x = abrirCpu === 0 ? 0 : -abrirCpu * GIRO_PLACA
      }
      const palanca = placa.getObjectByName('socket_lever')
      if (palanca !== undefined) {
        palanca.rotation.x = abrirCpu === 0 ? 0 : -abrirCpu * GIRO_PALANCA
      }
      for (let ranura = 0; ranura < 4; ranura += 1) {
        const seguros = [
          placa.getObjectByName(`ram_latch_${ranura}`),
          placa.getObjectByName(`ram_latch_b${ranura}`),
        ]
        for (const [lado, seguro] of seguros.entries()) {
          if (seguro !== undefined) {
            seguro.rotation.x = abrirRam === 0 ? 0 : (lado === 0 ? -1 : 1) * abrirRam * GIRO_SEGURO
          }
        }
      }
    }
  }

  const retirar = (objetivo: readonly PiezaEnVisor[]) => {
    const objetivoIds = new Set(objetivo.map(identificadorPieza))

    // Una pieza que vuelve al objetivo antes de terminar su salida no se
    // recarga: se cancela la salida, sigue siendo la misma pieza y se anima de
    // vuelta a su anclaje desde donde quedó.
    for (const [id, cargado] of [...saliendo]) {
      if (!objetivoIds.has(id)) {
        continue
      }
      saliendo.delete(id)
      tramos.delete(id)
      colocadas.set(id, cargado)
      cargado.modelo.visible = true
    }

    for (const [id, cargado] of [...colocadas]) {
      if (objetivoIds.has(id)) {
        continue
      }
      colocadas.delete(id)
      saliendo.set(id, cargado)
      cargado.modelo.visible = true
      programarSalida(cargado)
    }

    // Una pieza que se va puede cambiar el apoyo de las que quedan (el cooler
    // mide al CPU, las unidades SATA se reparten en la cubierta). Se recalcula
    // solo lo que sigue montado y se anima el ajuste.
    if (colocadas.size > 0) {
      const previas = new Map<string, Pose>()
      for (const [id, cargado] of colocadas) {
        previas.set(id, leerPose(cargado.modelo))
      }
      montarPiezas([...colocadas.values()], grupo)
      for (const [id, cargado] of colocadas) {
        const anterior = previas.get(id)
        if (anterior === undefined) {
          continue
        }
        const destino = leerPose(cargado.modelo)
        if (
          anterior.posicion.distanceToSquared(destino.posicion) < 1e-12 &&
          anterior.quaternion.angleTo(destino.quaternion) < 1e-6
        ) {
          continue
        }
        tramos.delete(id)
        programar({
          id,
          pieza: cargado.pieza,
          objeto: cargado.modelo,
          desde: anterior,
          hasta: destino,
          duracion: DURACION_AJUSTE,
          transcurrido: 0,
          tipo: 'ajuste',
        })
      }
    }

    if (hayAnimacion()) {
      ocultarCables()
    } else {
      reconstruirCables()
    }
  }

  const agregar = (cargados: readonly ModeloCargado[]) => {
    const nuevos: ModeloCargado[] = []
    for (const cargado of cargados) {
      const id = identificadorPieza(cargado.pieza)
      if (colocadas.has(id)) {
        // Ya está en escena: el modelo recién cargado sobra.
        soltar(cargado.modelo)
        continue
      }
      if (saliendo.has(id)) {
        // Vuelve antes de terminar su salida: se descarta el que salía y entra
        // el nuevo, así no quedan dos modelos de la misma pieza.
        const saliente = saliendo.get(id)
        saliendo.delete(id)
        tramos.delete(id)
        if (saliente !== undefined) {
          grupo.remove(saliente.modelo)
          soltar(saliente.modelo)
        }
      }
      nuevos.push(cargado)
    }
    if (nuevos.length === 0) {
      return
    }

    const previas = new Map<string, Pose>()
    for (const [id, cargado] of colocadas) {
      previas.set(id, leerPose(cargado.modelo))
    }

    const antes = new Set(colocadas.keys())
    montarPiezas([...colocadas.values(), ...nuevos], grupo)
    opciones.alColocar?.()

    // Repartir de nuevo puede dejar fuera una pieza que antes cabía. Retírala
    // de la escena sin cambiar el objetivo del armador; `resumen` informa el
    // déficit y el siguiente reparto la reincorpora si vuelve a haber sitio.
    for (const [id, cargado] of [...colocadas]) {
      if (cargado.modelo.parent === grupo) {
        cargado.modelo.visible = true
        continue
      }
      colocadas.delete(id)
      grupo.add(cargado.modelo)
      cargado.modelo.visible = false
      saliendo.set(id, cargado)
      programarSalida(cargado)
    }

    for (const [id, cargado] of colocadas) {
      const anterior = previas.get(id)
      if (anterior === undefined) {
        continue
      }
      const destino = leerPose(cargado.modelo)
      if (
        anterior.posicion.distanceToSquared(destino.posicion) < 1e-12 &&
        anterior.quaternion.angleTo(destino.quaternion) < 1e-6 &&
        anterior.escala.distanceToSquared(destino.escala) < 1e-12
      ) {
        continue
      }
      tramos.delete(id)
      programar({
        id,
        pieza: cargado.pieza,
        objeto: cargado.modelo,
        desde: anterior,
        hasta: destino,
        duracion: DURACION_AJUSTE,
        transcurrido: 0,
        tipo: 'ajuste',
      })
    }

    // Las piezas nuevas ya quedaron en su destino; se registran antes de
    // construir los cables para que el grupo refleje la configuración completa.
    const entradas: { cargado: ModeloCargado; destino: Pose }[] = []
    for (const cargado of nuevos) {
      const id = identificadorPieza(cargado.pieza)
      if (cargado.modelo.parent !== grupo) {
        // Sin ranura o sitio: el visor lo informa; no se dibuja apilado.
        soltar(cargado.modelo)
        continue
      }
      // `antes` evita tratar como nueva una pieza que ya estaba colocada.
      if (antes.has(id)) {
        continue
      }
      colocadas.set(id, cargado)
      entradas.push({ cargado, destino: leerPose(cargado.modelo) })
    }

    // Con todas las piezas en su destino, los cables ya se pueden trazar. Si
    // hay animación, quedan ocultos y se reconstruyen al asentar.
    reconstruirCables()

    for (const { cargado, destino } of entradas) {
      const id = identificadorPieza(cargado.pieza)
      const desde: Pose = {
        posicion: destino.posicion.clone().add(desplazamientoDeMontaje(cargado.pieza)),
        quaternion: destino.quaternion.clone(),
        escala: destino.escala.clone(),
      }
      escribirPose(cargado.modelo, desde)
      programar({
        id,
        pieza: cargado.pieza,
        objeto: cargado.modelo,
        desde,
        hasta: destino,
        duracion: DURACION_ENTRADA,
        transcurrido: 0,
        tipo: 'entrada',
      })
    }

    if (hayAnimacion()) {
      if (cables !== null) {
        cables.visible = false
      }
      cablesPendientes = true
    }
  }

  const actualizar = (dt: number) => {
    if (tramos.size === 0 && !cablesPendientes) {
      return false
    }
    let activo = false
    let cambio = false
    const delta = Math.max(0, dt)
    for (const tramo of [...tramos.values()]) {
      if (tramo.duracion <= 0) {
        finalizar(tramo)
        cambio = true
        continue
      }
      tramo.transcurrido += delta
      const avance = Math.min(1, tramo.transcurrido / tramo.duracion)
      interpolar(tramo, avance)
      cambio = true
      if (avance >= 1) {
        finalizar(tramo)
      } else {
        activo = true
      }
    }
    actualizarMecanismos()
    if (!activo && cablesPendientes) {
      reconstruirCables()
      cambio = true
    }
    if (cables !== null) {
      cables.visible = !activo && !hayAnimacion()
    }
    // El último cuadro de una animación también se redibuja: es el que deja la
    // pieza asentada y los cables visibles.
    return activo || cambio
  }

  const configurarAnimaciones = (activas: boolean) => {
    animaciones = activas
    if (activas) {
      return
    }
    for (const tramo of [...tramos.values()]) {
      finalizar(tramo)
    }
    actualizarMecanismos()
    reconstruirCables()
  }

  const resumen = (objetivo: readonly PiezaEnVisor[]): ResultadoMontaje => {
    const enEscena = new Set(colocadas.keys())
    const contar = (tipo: 'sata' | 'm2') => {
      const delTipo = objetivo.filter((pieza) => pieza.anclaje.tipo === tipo)
      const colocadasDelTipo = delTipo.filter((pieza) => enEscena.has(identificadorPieza(pieza)))
      return {
        total: delTipo.length,
        colocadas: colocadasDelTipo.length,
        sinColocar: delTipo.length - colocadasDelTipo.length,
      }
    }
    return { bahias: contar('sata'), tarjetas: contar('m2') }
  }

  const desmontar = () => {
    tramos.clear()
    for (const cargado of [...colocadas.values(), ...saliendo.values()]) {
      grupo.remove(cargado.modelo)
      soltar(cargado.modelo)
    }
    colocadas.clear()
    saliendo.clear()
    quitarCables()
  }

  return {
    presentes: () => new Set(colocadas.keys()),
    enEscena: () => new Set([...colocadas.keys(), ...saliendo.keys()]),
    retirar,
    agregar,
    actualizar,
    configurarAnimaciones,
    resumen,
    desmontar,
  }
}

/** Suavizado de entrada y salida (curva cúbica simétrica). */
function suavizar(valor: number): number {
  const t = Math.min(1, Math.max(0, valor))
  return t * t * (3 - 2 * t)
}
