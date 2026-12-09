/**
 * Conciliación entre la configuración objetivo, la escena y las cargas
 * pendientes del visor (spec 4.4).
 *
 * El visor ya no decide qué cargar en cada efecto: entrega el conjunto
 * objetivo y este control lo compara con lo que hay en la escena (incluidas
 * las piezas que están saliendo) y con los lotes de carga en curso.
 *
 * - Una pieza que todavía tiene modelo en escena nunca se vuelve a pedir.
 * - Un lote que resuelve después de un cambio de configuración solo monta las
 *   piezas que siguen en el objetivo; las demás se liberan una sola vez.
 * - Una pieza que se quita mientras carga no cancela la petición ya lanzada:
 *   cuando llega se libera, y si vuelve antes, se monta sin pedirla de nuevo.
 *
 * Así una secuencia rápida de altas y bajas no deja modelos duplicados,
 * recursos retenidos ni cargas repetidas de la misma pieza.
 */
import type { Object3D } from 'three'
import { cargarModelos, type CargaModelos, type ModeloCargado } from './carga'
import { identificadorPieza, type PiezaEnVisor } from './configuracion'
import type { ResultadoMontaje } from './montaje'
import type { ClaveModelo } from './registro'

/** Operaciones de la escena que necesita la conciliación. */
export interface EscenaSincronizable {
  retirar: (objetivo: readonly PiezaEnVisor[]) => void
  agregar: (cargados: readonly ModeloCargado[]) => void
  configurarAnimaciones: (activas: boolean) => void
  presentes: () => ReadonlySet<string>
  enEscena: () => ReadonlySet<string>
  resumen: (objetivo: readonly PiezaEnVisor[]) => ResultadoMontaje
  /**
   * Registra un oyente para cada asentamiento de la escena (sin transiciones)
   * y devuelve la baja. Sirve para republicar el resumen cuando la conciliación
   * interna admite una pieza retenida al terminar una salida.
   */
  suscribirAsentado: (oyente: () => void) => () => void
}

/** Avisos que el visor atiende al cambiar la escena. */
export interface AvisosSincronizacion {
  /**
   * Una pieza vigente no se pudo cargar. No es un fallo WebGL: la escena que
   * ya estaba dibujada sigue en pie y se recupera cuando la pieza sale del
   * objetivo. Se avisa una sola vez por fallo vigente.
   */
  alFallar: () => void
  /** El fallo dejó de estar vigente: la escena vuelve a cargar lo que falta. */
  alRecuperar: () => void
  /**
   * Conteo de unidades a mostrar; `null` mientras no haya modelos y falten
   * piezas, para no informar un conteo parcial como si faltaran unidades.
   */
  alUnidades: (unidades: ResultadoMontaje | null) => void
}

/** Control de la conciliación entre objetivo, escena y cargas. */
export interface Sincronizacion {
  /** Ajusta la escena al objetivo y dispara solo las cargas que faltan. */
  sincronizar: (
    objetivo: readonly PiezaEnVisor[],
    animaciones: boolean,
    avisos: AvisosSincronizacion,
  ) => void
  /** Cancela las cargas pendientes al desmontar el visor. */
  desmontar: () => void
}

/** Opciones de la conciliación. */
export interface OpcionesSincronizacion {
  escena: EscenaSincronizable
  cargar: (clave: ClaveModelo) => Promise<Object3D>
  liberar: (objeto: Object3D) => void
}

/** Lote de cargas lanzado para un conjunto de piezas que faltaban. */
interface Lote {
  piezas: readonly PiezaEnVisor[]
  /**
   * Peticiones en curso por identidad, no identidades pendientes.
   *
   * Una identidad puede llevar más de una petición en el mismo lote si el
   * objetivo llegó repetido. Contar evita soltarla al terminar la primera:
   * mientras quede una respuesta en camino, recuperar no debe volver a pedirla.
   */
  pendientes: Map<string, number>
  control: CargaModelos | null
  /** El lote ya avisó un fallo; sus pendientes descartados se recuperan. */
  fallo: boolean
}

/**
 * Crea el control de conciliación.
 *
 * Los lotes se guardan aunque su objetivo deje de estar vigente: la petición
 * ya está en curso y cancelarla obligaría a pedir otra vez las piezas que sí
 * siguen en la configuración. Al resolver, cada lote monta solo lo vigente.
 */
export function crearSincronizacion({
  escena,
  cargar,
  liberar,
}: OpcionesSincronizacion): Sincronizacion {
  const lotes = new Set<Lote>()
  let objetivoActual: readonly PiezaEnVisor[] = []
  let avisosActuales: AvisosSincronizacion | null = null
  let fallado = false
  let desmontado = false
  /** Identidades cuyo modelo falló y que siguen en el objetivo. */
  const fallosVigentes = new Set<string>()

  const idsObjetivo = (): Set<string> =>
    new Set(objetivoActual.map(identificadorPieza))

  /** Identidades que ya tienen una petición en curso. */
  const idsEnCamino = (): Set<string> => {
    const ids = new Set<string>()
    for (const lote of lotes) {
      for (const id of lote.pendientes.keys()) {
        ids.add(id)
      }
    }
    return ids
  }

  /**
   * Depura los fallos que dejaron de estar vigentes: la pieza salió del
   * objetivo o ya tiene modelo en escena. Actualiza `fallado` y devuelve solo
   * las transiciones, para avisar una vez por error vigente y una vez por
   * recuperación.
   */
  const depurarFallos = (): 'fallo' | 'recuperado' | null => {
    const ids = idsObjetivo()
    const enEscena = escena.enEscena()
    for (const id of [...fallosVigentes]) {
      if (!ids.has(id) || enEscena.has(id)) {
        fallosVigentes.delete(id)
      }
    }
    const antes = fallado
    fallado = fallosVigentes.size > 0
    if (antes === fallado) {
      return null
    }
    return fallado ? 'fallo' : 'recuperado'
  }

  /**
   * Publica el conteo solo cuando ya tiene modelo toda la configuración.
   *
   * Mientras una pieza sigue cargando no se puede saber si cabrá: se informa
   * `null` en vez de un parcial. Una pieza ya cargada que el reparto rechazó sí
   * cuenta como conocida, para avisar que la representación está incompleta.
   */
  const avisarUnidades = () => {
    if (avisosActuales === null) {
      return
    }
    const enEscena = escena.enEscena()
    const faltaCargar = objetivoActual.some(
      (pieza) => !enEscena.has(identificadorPieza(pieza)),
    )
    if (faltaCargar) {
      avisosActuales.alUnidades(null)
    } else {
      avisosActuales.alUnidades(escena.resumen(objetivoActual))
    }
  }

  /**
   * Relanza las piezas vigentes que un lote descartado dejó sin cargar.
   *
   * No repite identidades que ya tienen petición en curso ni las que fallaron
   * y siguen en el objetivo. Así un cambio rápido de configuración no duplica
   * cargas y un fallo vigente no se reintenta indefinidamente. Tampoco pide dos
   * veces la misma identidad: repetirla en el objetivo es la misma pieza en el
   * mismo anclaje, un solo modelo; las unidades que sí son distintas se
   * diferencian por su anclaje y conservan su propia petición.
   */
  const recuperar = (piezas: readonly PiezaEnVisor[]) => {
    const ids = idsObjetivo()
    const enEscena = escena.enEscena()
    const enCamino = idsEnCamino()
    const pedidas = new Set<string>()
    const faltan = piezas.filter((pieza) => {
      const id = identificadorPieza(pieza)
      const falta =
        ids.has(id) &&
        !enEscena.has(id) &&
        !enCamino.has(id) &&
        !fallosVigentes.has(id)
      if (!falta || pedidas.has(id)) {
        return false
      }
      pedidas.add(id)
      return true
    })
    if (faltan.length > 0) {
      iniciarLote(faltan)
    }
  }

  /**
   * Suelta una petición cuando termina su carga.
   *
   * Una identidad se suelta recién cuando termina su última petición: si el
   * mismo lote lleva dos respuestas de la misma identidad, la primera no la
   * libera ni dispara la recuperación. El lote sigue registrado mientras quede
   * alguna petición en curso, así la recuperación no vuelve a pedir una pieza
   * que todavía está en camino. Al terminar la última, un lote fallido recupera
   * sus piezas vigentes; los modelos tardíos ya los libera la carga.
   */
  const terminarPeticion = (lote: Lote, pieza: PiezaEnVisor): void => {
    const id = identificadorPieza(pieza)
    const restantes = (lote.pendientes.get(id) ?? 0) - 1
    if (restantes > 0) {
      lote.pendientes.set(id, restantes)
      return
    }
    lote.pendientes.delete(id)
    if (lote.pendientes.size > 0) {
      return
    }
    lotes.delete(lote)
    if (desmontado || !lote.fallo || fallado) {
      return
    }
    recuperar(lote.piezas)
    avisarUnidades()
  }

  const iniciarLote = (piezas: readonly PiezaEnVisor[]): void => {
    const pendientes = new Map<string, number>()
    for (const pieza of piezas) {
      const id = identificadorPieza(pieza)
      pendientes.set(id, (pendientes.get(id) ?? 0) + 1)
    }
    const lote: Lote = {
      piezas,
      pendientes,
      control: null,
      fallo: false,
    }
    lotes.add(lote)
    lote.control = cargarModelos({
      piezas,
      cargar,
      liberar,
      alTerminar: (pieza) => terminarPeticion(lote, pieza),
      montar: (cargados) => {
        lotes.delete(lote)
        // Si ya falló otra carga o el visor se desmontó, no tocar la escena:
        // estos modelos ya no tienen dueño y se liberan en el acto.
        const ids = idsObjetivo()
        const enEscena = escena.enEscena()
        // Una identidad representa una sola pieza física en su anclaje: si el
        // lote trajo dos respuestas para ella, solo la primera se monta y la
        // otra se libera, sin perder las identidades distintas del lote.
        //
        // La identidad no cambia cuando llega un informe o una medida nueva,
        // pero la pieza capturada al pedir el modelo sí queda vieja. Se monta
        // con la versión vigente del último objetivo, no con la capturada.
        const piezasVigentes = new Map(
          objetivoActual.map((pieza) => [identificadorPieza(pieza), pieza]),
        )
        const agregadas = new Set<string>()
        const vigentes: ModeloCargado[] = []
        for (const cargado of cargados) {
          const id = identificadorPieza(cargado.pieza)
          if (
            fallado ||
            !ids.has(id) ||
            enEscena.has(id) ||
            agregadas.has(id)
          ) {
            liberar(cargado.modelo)
            continue
          }
          agregadas.add(id)
          const pieza = piezasVigentes.get(id)
          vigentes.push(pieza === undefined ? cargado : { pieza, modelo: cargado.modelo })
        }
        if (vigentes.length > 0) {
          escena.agregar(vigentes)
        }
        avisarUnidades()
      },
      alFallar: (fallidas) => {
        // El lote no se borra: puede quedar alguna petición en curso. Su
        // identidad se libera en `terminarPeticion` y recién ahí se recupera.
        lote.fallo = true
        if (avisosActuales === null) {
          return
        }
        for (const pieza of fallidas) {
          fallosVigentes.add(identificadorPieza(pieza))
        }
        const transicion = depurarFallos()
        if (transicion !== null) {
          avisosActuales[transicion === 'fallo' ? 'alFallar' : 'alRecuperar']()
        }
        if (fallado) {
          // El error sigue vigente: no se reintenta la misma pieza, para no
          // entrar en un bucle de cargas. La escena ya dibujada se conserva.
          return
        }
        // El lote quedó obsoleto antes de fallar. Las piezas que siguen en la
        // configuración se vuelven a pedir: la petición fallida las descartó
        // junto con la que ya no estaba seleccionada.
        recuperar(lote.piezas)
        avisarUnidades()
      },
    })
  }

  // La conciliación interna del montaje puede admitir una pieza retenida al
  // asentarse una salida. Hay que publicar el resumen nuevo, no el anterior.
  const desuscribirAsentado = escena.suscribirAsentado(avisarUnidades)

  const sincronizar = (
    objetivo: readonly PiezaEnVisor[],
    animaciones: boolean,
    avisos: AvisosSincronizacion,
  ) => {
    objetivoActual = objetivo
    avisosActuales = avisos

    // Primero se concilia la escena: reincorpora las piezas que vuelven y
    // arranca las salidas de las que se van. Recién después se asientan las
    // animaciones desactivadas, para no liberar una pieza que sigue en el
    // objetivo.
    escena.retirar(objetivo)
    escena.configurarAnimaciones(animaciones)

    // El fallo de una pieza que ya salió del objetivo deja de ser vigente y el
    // visor puede recuperarse; si la pieza vuelve, se pedirá de nuevo.
    if (depurarFallos() === 'recuperado') {
      avisos.alRecuperar()
    }

    const enEscena = escena.enEscena()
    const enCamino = idsEnCamino()
    const faltantes = objetivo.filter((pieza) => {
      const id = identificadorPieza(pieza)
      return !enEscena.has(id) && !enCamino.has(id) && !fallosVigentes.has(id)
    })
    if (!fallado && faltantes.length > 0) {
      iniciarLote(faltantes)
    }
    avisarUnidades()
  }

  return {
    sincronizar,
    desmontar: () => {
      desmontado = true
      for (const lote of lotes) {
        lote.control?.cancelar()
      }
      lotes.clear()
      fallosVigentes.clear()
      fallado = false
      desuscribirAsentado()
      avisosActuales = null
    },
  }
}
