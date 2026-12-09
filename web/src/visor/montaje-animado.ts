/**
 * Montaje animado del visor (spec 4.4).
 *
 * Mantiene una única escena y concilia las piezas contra el estado que entrega
 * el armador: las que entran bajan hasta su anclaje con una animación corta,
 * las que salen se retiran con la misma trayectoria al revés y las que ya
 * estaban conservan su sitio. También mueve la palanca del socket y los seguros
 * de la RAM mientras el CPU o los módulos entran o salen.
 *
 * La admisión la decide siempre el reparto geométrico: cada conciliación
 * devuelve qué identidades caben y cuáles no. Una pieza rechazada conserva su
 * modelo retenido fuera del grupo —no se dibuja ni cuenta— y vuelve sola cuando
 * otra salida libera sitio, sin recargarla. Así una unidad que no entra no se
 * confunde con una colocada solo porque su modelo siga colgando del grupo.
 *
 * Los cables se construyen con las posiciones reales de los conectores de las
 * piezas colocadas y permanecen ocultos mientras hay una animación en curso. Se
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

/** Origen de una pieza dentro de una conciliación. */
interface Candidato {
  cargado: ModeloCargado
  origen: 'colocada' | 'retenida' | 'saliendo' | 'nueva'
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
  /**
   * Se llama cuando la escena queda asentada (sin transiciones en curso), para
   * revisar la caja real después de una salida o de un cambio de piezas base.
   */
  alAsentar?: () => void
}

/** Control del montaje animado que usa el visor. */
export interface MontajeAnimado {
  /** Identidades de las piezas colocadas y fuera de animación de salida. */
  presentes: () => ReadonlySet<string>
  /**
   * Identidades con un modelo propio: colocadas, retenidas por falta de sitio y
   * en salida. Una pieza retenida o que está saliendo no se debe volver a pedir.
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
  /**
   * Identificadores de catálogo de las piezas colocadas y visibles, en orden de
   * montaje y sin repetir. El visor los usa para recorrerlas con el teclado.
   */
  seleccionables: () => number[]
  /**
   * Registra un oyente para cada asentamiento (sin transiciones) y devuelve la
   * baja. El visor lo usa para republicar el resumen cuando una salida libera
   * sitio y admite una pieza retenida.
   */
  suscribirAsentado: (oyente: () => void) => () => void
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
  /** Piezas admitidas por el reparto y dibujadas en el grupo. */
  const colocadas = new Map<string, ModeloCargado>()
  /** Piezas del objetivo sin sitio: conservan su modelo, pero no se dibujan. */
  const retenidas = new Map<string, ModeloCargado>()
  /** Piezas fuera del objetivo que todavía están saliendo. */
  const saliendo = new Map<string, ModeloCargado>()
  /** Una transición por identidad: nunca hay dos piezas del mismo id. */
  const tramos = new Map<string, Tramo>()
  const liberados = new WeakSet<THREE.Object3D>()
  let cables: THREE.Object3D | null = null
  let cablesPendientes = false
  /** Último objetivo entregado por el armador. */
  let objetivo: readonly PiezaEnVisor[] = []
  /** Solo se retiran piezas después de que el armador fijó un objetivo. */
  let objetivoFijado = false
  /** Una salida terminó y liberó sitio: hay que reconciliar el objetivo. */
  let reconciliarAlAsentar = false
  /** Oyentes que el visor registra para republicar su resumen al asentarse. */
  const oyentesAsentado = new Set<() => void>()
  /** Última versión de cada pieza del objetivo, por identidad. */
  const piezasVigentes = new Map<string, PiezaEnVisor>()

  /**
   * Aplica el último objetivo sobre las piezas que ya tienen modelo.
   *
   * La identidad es la instancia (categoría, clave, anclaje y componente); los
   * datos de presentación y geometría pueden llegar después, con el informe del
   * validador o las medidas del catálogo. Se actualizan en el sitio para no
   * pedir y recargar un modelo que ya está en escena. La siguiente
   * conciliación vuelve a medir y a resaltar con estos datos.
   */
  const actualizarDatos = (piezas: readonly PiezaEnVisor[]) => {
    piezasVigentes.clear()
    for (const pieza of piezas) {
      piezasVigentes.set(identificadorPieza(pieza), pieza)
    }
    for (const mapa of [colocadas, retenidas, saliendo]) {
      for (const [id, cargado] of mapa) {
        const vigente = piezasVigentes.get(id)
        if (vigente !== undefined) {
          cargado.pieza = vigente
        }
      }
    }
  }

  const avisarAsentado = () => {
    opciones.alAsentar?.()
    for (const oyente of [...oyentesAsentado]) {
      oyente()
    }
  }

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

  const mismaPose = (a: Pose, b: Pose): boolean =>
    a.posicion.distanceToSquared(b.posicion) < 1e-12 &&
    a.quaternion.angleTo(b.quaternion) < 1e-6 &&
    a.escala.distanceToSquared(b.escala) < 1e-12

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
        reconciliarAlAsentar = true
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
    // Una pieza que está saliendo o retenida no aporta cables: su posición ya
    // no representa la configuración y dejaría un cable colgando de la nada.
    const nuevo = construirEnOrigen()
    if (nuevo === null) {
      return
    }
    grupo.add(nuevo)
    cables = nuevo
    cables.visible = tramos.size === 0
  }

  const hayAnimacion = () => tramos.size > 0

  const haySalidas = () =>
    [...tramos.values()].some((tramo) => tramo.tipo === 'salida')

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

  /**
   * Ajusta la escena al último objetivo y a los modelos recién cargados.
   *
   * El reparto devuelve explícitamente las identidades admitidas: una pieza
   * que ya estaba en el grupo pero ahora no cabe pasa a retenida, y una
   * retenida que recupera sitio vuelve a entrar. El parentesco con el grupo no
   * se usa nunca como prueba de admisión.
   */
  const conciliar = (nuevos: readonly ModeloCargado[]) => {
    const idsObjetivo = new Set(objetivo.map(identificadorPieza))

    // Recién cargadas: una identidad ya tiene dueño, aunque esté saliendo.
    const aceptados: ModeloCargado[] = []
    for (const cargado of nuevos) {
      const id = identificadorPieza(cargado.pieza)
      if (colocadas.has(id) || retenidas.has(id)) {
        soltar(cargado.modelo)
        continue
      }
      if (saliendo.has(id)) {
        const viejo = saliendo.get(id)
        saliendo.delete(id)
        tramos.delete(id)
        if (viejo !== undefined) {
          grupo.remove(viejo.modelo)
          soltar(viejo.modelo)
        }
      }
      aceptados.push(cargado)
    }

    // Lo que deja el objetivo: lo colocado empieza a salir y lo retenido se
    // libera sin animación porque nunca se dibujó. Antes del primer `retirar`
    // el armador no fijó objetivo: lo agregado no retira nada.
    if (objetivoFijado) {
      for (const [id, cargado] of [...colocadas]) {
        if (idsObjetivo.has(id)) {
          continue
        }
        colocadas.delete(id)
        saliendo.set(id, cargado)
        cargado.modelo.visible = true
        programarSalida(cargado)
      }
      for (const [id, cargado] of [...retenidas]) {
        if (idsObjetivo.has(id)) {
          continue
        }
        retenidas.delete(id)
        grupo.remove(cargado.modelo)
        soltar(cargado.modelo)
      }
    }

    const candidatos: Candidato[] = []
    for (const cargado of colocadas.values()) {
      candidatos.push({ cargado, origen: 'colocada' })
    }
    for (const cargado of retenidas.values()) {
      candidatos.push({ cargado, origen: 'retenida' })
    }
    for (const [id, cargado] of saliendo) {
      if (idsObjetivo.has(id)) {
        candidatos.push({ cargado, origen: 'saliendo' })
      }
    }
    for (const cargado of aceptados) {
      // La carga puede haber empezado antes de que llegara el último informe o
      // las medidas: se monta con la versión vigente, no con la capturada.
      const vigente = piezasVigentes.get(identificadorPieza(cargado.pieza))
      if (vigente !== undefined) {
        cargado.pieza = vigente
      }
      candidatos.push({ cargado, origen: 'nueva' })
    }

    if (candidatos.length > 0) {
      const previas = new Map<string, Pose>()
      for (const { cargado } of candidatos) {
        if (cargado.modelo.parent === grupo) {
          previas.set(identificadorPieza(cargado.pieza), leerPose(cargado.modelo))
        }
      }

      const resultado = montarPiezas(
        candidatos.map((candidato) => candidato.cargado),
        grupo,
      )
      opciones.alColocar?.()

      for (const { cargado, origen } of candidatos) {
        const id = identificadorPieza(cargado.pieza)
        if (!resultado.admitidas.has(id)) {
          // Rechazada: se conserva el modelo fuera del grupo, sin sumar al
          // conteo ni a los cables; vuelve cuando haya sitio.
          if (origen === 'colocada') {
            colocadas.delete(id)
          } else if (origen === 'saliendo') {
            saliendo.delete(id)
          }
          tramos.delete(id)
          grupo.remove(cargado.modelo)
          cargado.modelo.visible = true
          retenidas.set(id, cargado)
          continue
        }

        if (origen === 'colocada') {
          const anterior = previas.get(id)
          if (anterior === undefined) {
            continue
          }
          const destino = leerPose(cargado.modelo)
          if (mismaPose(anterior, destino)) {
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
          continue
        }

        // Entra por primera vez, vuelve de una salida o recupera sitio.
        saliendo.delete(id)
        retenidas.delete(id)
        colocadas.set(id, cargado)
        cargado.modelo.visible = true
        const destino = leerPose(cargado.modelo)
        const anterior = previas.get(id)
        const desde: Pose =
          anterior ??
          {
            posicion: destino.posicion
              .clone()
              .add(desplazamientoDeMontaje(cargado.pieza)),
            quaternion: destino.quaternion.clone(),
            escala: destino.escala.clone(),
          }
        escribirPose(cargado.modelo, desde)
        tramos.delete(id)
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
    }

    if (hayAnimacion()) {
      reconstruirCables()
      if (cables !== null) {
        cables.visible = false
      }
      cablesPendientes = true
    } else {
      reconstruirCables()
    }
    if (!haySalidas()) {
      reconciliarAlAsentar = false
    }
  }

  const retirar = (nuevoObjetivo: readonly PiezaEnVisor[]) => {
    objetivoFijado = true
    objetivo = nuevoObjetivo
    actualizarDatos(nuevoObjetivo)
    conciliar([])
    // Una salida sin animación se asienta en el acto: nadie más avisará.
    if (!hayAnimacion()) {
      avisarAsentado()
    }
  }

  const agregar = (cargados: readonly ModeloCargado[]) => {
    if (cargados.length === 0) {
      return
    }
    conciliar(cargados)
    if (!hayAnimacion()) {
      avisarAsentado()
    }
  }

  const actualizar = (dt: number) => {
    if (tramos.size === 0 && !cablesPendientes && !reconciliarAlAsentar) {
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
    // Al terminar la última salida se liberó sitio: se concilia el objetivo
    // vigente una sola vez. Las entradas que eso programe no vuelven a
    // disparar la conciliación, así que no hay bucles.
    if (reconciliarAlAsentar && !haySalidas()) {
      reconciliarAlAsentar = false
      conciliar([])
      activo = activo || hayAnimacion()
      cambio = true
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
    // pieza asentada y los cables visibles. Aquí se revisa además la caja real,
    // porque una salida cambia el tamaño de la escena.
    if (cambio && tramos.size === 0) {
      avisarAsentado()
    }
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
    if (reconciliarAlAsentar && !haySalidas()) {
      reconciliarAlAsentar = false
      conciliar([])
    }
    actualizarMecanismos()
    if (cablesPendientes) {
      reconstruirCables()
    }
    // Desactivar las animaciones asienta todo en el acto: misma revisión de
    // caja que al terminar la última transición.
    if (tramos.size === 0) {
      avisarAsentado()
    }
  }

  const resumen = (objetivoConsultado: readonly PiezaEnVisor[]): ResultadoMontaje => {
    const enEscena = new Set(colocadas.keys())
    const admitidas = new Set<string>()
    const rechazadas = new Set<string>()
    for (const pieza of objetivoConsultado) {
      const id = identificadorPieza(pieza)
      if (enEscena.has(id)) {
        admitidas.add(id)
      } else {
        rechazadas.add(id)
      }
    }
    const contar = (tipo: 'sata' | 'm2') => {
      // Una identidad repetida en el objetivo sigue teniendo un solo modelo: se
      // cuenta una vez. Los anclajes distintos son instancias legítimas, porque
      // el anclaje forma parte de la identidad.
      const vistas = new Set<string>()
      let total = 0
      let colocadasDelTipo = 0
      for (const pieza of objetivoConsultado) {
        if (pieza.anclaje.tipo !== tipo) {
          continue
        }
        const id = identificadorPieza(pieza)
        if (vistas.has(id)) {
          continue
        }
        vistas.add(id)
        total += 1
        if (enEscena.has(id)) {
          colocadasDelTipo += 1
        }
      }
      return {
        total,
        colocadas: colocadasDelTipo,
        sinColocar: total - colocadasDelTipo,
      }
    }
    return {
      bahias: contar('sata'),
      tarjetas: contar('m2'),
      admitidas,
      rechazadas,
    }
  }

  const desmontar = () => {
    tramos.clear()
    for (const cargado of [...colocadas.values(), ...retenidas.values(), ...saliendo.values()]) {
      grupo.remove(cargado.modelo)
      soltar(cargado.modelo)
    }
    colocadas.clear()
    retenidas.clear()
    saliendo.clear()
    quitarCables()
    cablesPendientes = false
    reconciliarAlAsentar = false
    objetivoFijado = false
    objetivo = []
    oyentesAsentado.clear()
    piezasVigentes.clear()
  }

  return {
    presentes: () => new Set(colocadas.keys()),
    enEscena: () => new Set([...colocadas.keys(), ...retenidas.keys(), ...saliendo.keys()]),
    retirar,
    agregar,
    actualizar,
    configurarAnimaciones,
    resumen,
    seleccionables: () => {
      const ids: number[] = []
      for (const cargado of colocadas.values()) {
        const id = cargado.pieza.componenteId
        if (typeof id === 'number' && !ids.includes(id)) {
          ids.push(id)
        }
      }
      return ids
    },
    suscribirAsentado: (oyente) => {
      oyentesAsentado.add(oyente)
      return () => {
        oyentesAsentado.delete(oyente)
      }
    },
    desmontar,
  }
}

/** Suavizado de entrada y salida (curva cúbica simétrica). */
function suavizar(valor: number): number {
  const t = Math.min(1, Math.max(0, valor))
  return t * t * (3 - 2 * t)
}
