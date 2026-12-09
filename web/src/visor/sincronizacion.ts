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
}

/** Avisos que el visor atiende al cambiar la escena. */
export interface AvisosSincronizacion {
  /** La carga falló: el visor no puede mostrar la escena. */
  alFallar: () => void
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
  ids: Set<string>
  control: CargaModelos | null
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

  const iniciarLote = (piezas: readonly PiezaEnVisor[]): void => {
    const lote: Lote = { ids: new Set(piezas.map(identificadorPieza)), control: null }
    lotes.add(lote)
    lote.control = cargarModelos({
      piezas,
      cargar,
      liberar,
      montar: (cargados) => {
        lotes.delete(lote)
        // Si ya falló otra carga o el visor se desmontó, no tocar la escena:
        // estos modelos ya no tienen dueño y se liberan en el acto.
        const idsObjetivo = new Set(objetivoActual.map(identificadorPieza))
        const enEscena = escena.enEscena()
        const vigentes: ModeloCargado[] = []
        for (const cargado of cargados) {
          const id = identificadorPieza(cargado.pieza)
          if (fallado || !idsObjetivo.has(id) || enEscena.has(id)) {
            liberar(cargado.modelo)
            continue
          }
          vigentes.push(cargado)
        }
        if (vigentes.length > 0) {
          escena.agregar(vigentes)
        }
        avisarUnidades()
      },
      alFallar: () => {
        lotes.delete(lote)
        if (fallado) {
          return
        }
        fallado = true
        avisosActuales?.alFallar()
      },
    })
  }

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

    const enEscena = escena.enEscena()
    const enCamino = new Set<string>()
    for (const lote of lotes) {
      for (const id of lote.ids) {
        enCamino.add(id)
      }
    }
    const faltantes = objetivo.filter((pieza) => {
      const id = identificadorPieza(pieza)
      return !enEscena.has(id) && !enCamino.has(id)
    })
    if (faltantes.length > 0) {
      iniciarLote(faltantes)
    }
    avisarUnidades()
  }

  return {
    sincronizar,
    desmontar: () => {
      for (const lote of lotes) {
        lote.control?.cancelar()
      }
      lotes.clear()
      avisosActuales = null
    },
  }
}
