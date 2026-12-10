/**
 * Entrada del visor 3D (specs 4.1, 4.3, 4.6 y ui/l3).
 *
 * El servidor solo muestra un estado de preparación: `three` y los modelos se
 * cargan en el navegador. El visor es siempre visible en el armador y siempre
 * 3D; sin WebGL o si el renderizador falla, se informa «Visor 3D no
 * disponible» y no se dibuja una vista alternativa ni se simula compatibilidad.
 *
 * El panel de controles acompaña al canvas como columna propia en escritorio y
 * se pliega en móvil. El visor observa la configuración del armador y no guarda
 * estado propio de qué piezas hay: cada cambio en la lista vuelve a resolver
 * los modelos.
 */
import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  type CompatibilityReport,
  type Severity,
  etiquetaSeveridad,
} from '../lib/compatibilidad'
import {
  CORTE_TRES_COLUMNAS_REM,
  claseColumnaControles,
  claseColumnaVisor,
} from '../lib/armador-layout'
import { Icono } from '../components/icon'
import {
  MAX_MODULOS_RAM,
  resolverVisor,
  type AvisoVisor,
  type PiezaConfiguracion,
  type PiezaEnVisor,
} from './configuracion'
import {
  aplicarCompatibilidad,
  excesoGpuMm,
  explicacionesPieza,
  textoExcesoGpu,
} from './compatibilidad-visor'
import { puedeMostrar3d } from './soporte'
import {
  CONTROLES_INICIALES,
  alternarControl,
  controlesIniciales,
  elegirVistaMontaje,
  nombreCaptura,
  type ControlVista,
  type EstadoControlesVista,
  type VistaMontaje,
} from './controles-vista'
import {
  mensajeCapturaFallida,
  type ResultadoCaptura,
} from './captura-visor'
import type { AjustesCalidad } from './calidad-visor'
import { VISTA_INICIAL, type VistaCamaraId } from './escena'
import { ajustesDelDispositivo } from './perfil-dispositivo'
import { PanelControlesVista } from './controles-vista-panel'
import type { EscenaVisor } from './visor-3d'

const Visor3D = lazy(() => import('./visor-3d'))

interface DestinosVisor {
  visor: string
  controles: string
}

interface PortalesVisor {
  visor: HTMLElement
  controles: HTMLElement
}

/** Selecciona anclajes con el mismo corte CSS, sin consultar el viewport en SSR. */
export function destinosVisor(escritorio: boolean): DestinosVisor {
  return escritorio
    ? {
        visor: 'armador-slot-visor-escritorio',
        controles: 'armador-slot-controles-escritorio',
      }
    : {
        visor: 'armador-slot-visor-movil',
        controles: 'armador-slot-controles-movil',
      }
}

/** Recupera el último control del panel si el breakpoint ya lo desenfocó. */
export function debeRecuperarFocoControles(
  focoActualEnControles: boolean,
  focoAnteriorEnControles: boolean,
  documentoEnfocado: boolean,
): boolean {
  return focoActualEnControles || (focoAnteriorEnControles && documentoEnfocado)
}

interface VisorProps {
  /** Piezas de la configuración en curso; cada una aporta su `model_key`. */
  piezas: readonly PiezaConfiguracion[]
  /** Informe del validador; el visor solo lo muestra, nunca lo calcula. */
  informe?: CompatibilityReport | null
}

/** Vista que corresponde mostrar según el soporte y el inicio del visor. */
export type VistaVisor = 'preparando' | 'no-disponible' | '3d'

/** Sin WebGL o con fallo del renderizador, el visor no se muestra. */
export function elegirVista(soporte: boolean | null, falloWebgl: boolean): VistaVisor {
  if (soporte === null) {
    return 'preparando'
  }
  if (!soporte || falloWebgl) {
    return 'no-disponible'
  }
  return '3d'
}

/** Reaplica una cámara elegida de nuevo, aunque React mantenga el mismo estado. */
export function aplicarVistaCamaraSiRepetida(
  actual: VistaCamaraId,
  elegida: VistaCamaraId,
  aplicar: (vista: VistaCamaraId) => void,
): void {
  if (actual === elegida) {
    aplicar(elegida)
  }
}

export function Visor({ piezas, informe = null }: VisorProps) {
  const [soporte, setSoporte] = useState<boolean | null>(null)
  // Fallo real del renderizador: WebGL no puede mostrarse y no hay reintento.
  const [falloWebgl, setFalloWebgl] = useState(false)
  // Fallo de carga de una pieza: es recuperable y no desmonta la escena.
  const [falloPieza, setFalloPieza] = useState(false)
  const [calidad] = useState<AjustesCalidad>(ajustesDelDispositivo)
  // El servidor no conoce el equipo: el perfil se aplica tras montar para no
  // romper la hidratación de las casillas.
  const [controles, setControles] = useState<EstadoControlesVista>(CONTROLES_INICIALES)
  const [animaciones, setAnimaciones] = useState(true)
  const [vistaActiva, setVistaActiva] = useState<VistaCamaraId>(VISTA_INICIAL)
  const [seleccion, setSeleccion] = useState<number | null>(null)
  const [mensajeCaptura, setMensajeCaptura] = useState<string | null>(null)
  const [panelAbierto, setPanelAbierto] = useState(false)
  const [portales, setPortales] = useState<PortalesVisor | null>(null)
  const escena = useRef<EscenaVisor | null>(null)

  useEffect(() => {
    setSoporte(puedeMostrar3d())
  }, [])

  useEffect(() => {
    const visor = document.createElement('div')
    visor.className = claseColumnaVisor
    const controles = document.createElement('aside')
    controles.className = `${claseColumnaControles} min-w-0`
    controles.setAttribute('aria-label', 'Panel de controles')
    let ultimoFocoControles: HTMLElement | null = null

    const alEnfocar = (evento: FocusEvent) => {
      const objetivo = evento.target
      if (!(objetivo instanceof HTMLElement)) return
      if (controles.contains(objetivo)) {
        ultimoFocoControles = objetivo
      } else {
        ultimoFocoControles = null
      }
    }
    const alInteractuarFueraDePortales = (evento: PointerEvent) => {
      const objetivo = evento.target
      if (
        objetivo instanceof Node &&
        !controles.contains(objetivo) &&
        !visor.contains(objetivo)
      ) {
        ultimoFocoControles = null
      }
    }
    document.addEventListener('focusin', alEnfocar, true)
    document.addEventListener('pointerdown', alInteractuarFueraDePortales, true)

    const consulta = window.matchMedia(`(min-width: ${CORTE_TRES_COLUMNAS_REM}rem)`)
    const reubicar = (escritorio: boolean) => {
      const destinos = destinosVisor(escritorio)
      const destinoVisor = document.getElementById(destinos.visor)
      const destinoControles = document.getElementById(destinos.controles)
      if (destinoVisor === null || destinoControles === null) return

      const focoVisor = visor.contains(document.activeElement)
        ? (document.activeElement as HTMLElement)
        : null
      const focoActivoEnControles = controles.contains(document.activeElement)
      const focoControles = debeRecuperarFocoControles(
        focoActivoEnControles,
        ultimoFocoControles !== null,
        document.hasFocus(),
      )
        ? focoActivoEnControles
          ? (document.activeElement as HTMLElement)
          : ultimoFocoControles
        : null
      destinoVisor.appendChild(visor)
      destinoControles.appendChild(controles)
      if (focoVisor instanceof HTMLElement) focoVisor.focus({ preventScroll: true })
      if (focoControles !== null) {
        const esToggle = focoControles.matches('.armador-controles-toggle')
        const focoSustituto = escritorio
          ? esToggle
            ? controles.querySelector<HTMLElement>('input, button:not(.armador-controles-toggle)')
            : focoControles
          : esToggle
            ? focoControles
            : controles.querySelector<HTMLElement>('.armador-controles-toggle')
        focoSustituto?.focus({ preventScroll: true })
      }
    }
    const alCambiarAncho = (evento: MediaQueryListEvent) => reubicar(evento.matches)

    reubicar(consulta.matches)
    consulta.addEventListener('change', alCambiarAncho)
    setPortales({ visor, controles })

    return () => {
      consulta.removeEventListener('change', alCambiarAncho)
      document.removeEventListener('focusin', alEnfocar, true)
      document.removeEventListener('pointerdown', alInteractuarFueraDePortales, true)
      visor.remove()
      controles.remove()
    }
  }, [])

  useEffect(() => {
    setControles(controlesIniciales(calidad.cables))
    setAnimaciones(calidad.animaciones)
  }, [calidad])

  const alFallarWebgl = useCallback(() => setFalloWebgl(true), [])
  const alFallarPieza = useCallback(() => setFalloPieza(true), [])
  const alRecuperarPieza = useCallback(() => setFalloPieza(false), [])
  const registrarEscena = useCallback((api: EscenaVisor | null) => {
    escena.current = api
  }, [])
  const elegirCamara = (vista: VistaCamaraId) => {
    aplicarVistaCamaraSiRepetida(vistaActiva, vista, (elegida) =>
      escena.current?.aplicarVista(elegida),
    )
    setVistaActiva(vista)
  }

  const resolucion = resolverVisor(piezas)
  const compatibles = aplicarCompatibilidad(resolucion.piezas, informe)
  const puedeAislar = compatibles.some((pieza) => typeof pieza.componenteId === 'number')

  const cambiarVista = (vista: VistaMontaje) => {
    if (vista === 'pieza') {
      const colocadas = escena.current?.seleccionables() ?? []
      if (seleccion === null || !colocadas.includes(seleccion)) {
        const primera =
          colocadas[0] ??
          compatibles.find((pieza) => typeof pieza.componenteId === 'number')?.componenteId
        if (primera === undefined) {
          return
        }
        setSeleccion(primera)
      }
    }
    setControles((previos) => elegirVistaMontaje(previos, vista))
  }

  const capturar = () => {
    const resultado: ResultadoCaptura =
      escena.current?.capturar() ?? { estado: 'fallo', motivo: 'navegador' }
    if (resultado.estado === 'fallo') {
      setMensajeCaptura(mensajeCapturaFallida(resultado.motivo))
      return
    }
    const enlace = document.createElement('a')
    enlace.href = resultado.dataUrl
    enlace.download = nombreCaptura()
    document.body.appendChild(enlace)
    enlace.click()
    enlace.remove()
    setMensajeCaptura('Captura descargada.')
  }

  const contenidoVisor = (
    <ContenidoVisor
      piezas={compatibles}
      avisos={resolucion.avisos}
      informe={informe}
      soporte={soporte}
      falloWebgl={falloWebgl}
      falloPieza={falloPieza}
      alFallarWebgl={alFallarWebgl}
      alFallarPieza={alFallarPieza}
      alRecuperarPieza={alRecuperarPieza}
      seleccion={seleccion}
      alSeleccionar={setSeleccion}
      calidad={calidad}
      controles={controles}
      animaciones={animaciones}
      vistaActiva={vistaActiva}
      alRegistrarEscena={registrarEscena}
    />
  )

  const panelControles = (
    <>
      <button
        type="button"
        aria-expanded={panelAbierto}
        aria-controls="controles-vista"
        onClick={() => setPanelAbierto((abierto) => !abierto)}
        className="armador-controles-toggle mb-gutter-sm min-h-11 w-full items-center justify-between border border-outline-variant px-gutter-sm text-label-sm text-on-surface"
      >
        Controles de vista
        <Icono nombre={panelAbierto ? 'chevronLeft' : 'chevronRight'} className="size-4" />
      </button>
      <div id="controles-vista" data-abierto={panelAbierto} className="armador-controles-panel">
        <PanelControlesVista
          estado={controles}
          puedeAislar={puedeAislar}
          alAlternar={(control: ControlVista) =>
            setControles((previos) => alternarControl(previos, control))
          }
          alElegirVista={cambiarVista}
          alCapturar={capturar}
          mensajeCaptura={mensajeCaptura}
          vistaCamara={vistaActiva}
          alElegirCamara={elegirCamara}
          animaciones={animaciones}
          alAlternarAnimaciones={setAnimaciones}
        />
      </div>
    </>
  )

  if (portales === null) {
    return (
      <>
        <div className={claseColumnaVisor}>{contenidoVisor}</div>
        <aside className={`${claseColumnaControles} min-w-0`} aria-label="Panel de controles">
          {panelControles}
        </aside>
      </>
    )
  }

  return (
    <>
      {createPortal(contenidoVisor, portales.visor)}
      {createPortal(panelControles, portales.controles)}
    </>
  )
}

interface ContenidoVisorProps {
  piezas: readonly PiezaEnVisor[]
  /** Avisos de representación de la RAM; no declaran compatibilidad. */
  avisos?: readonly AvisoVisor[]
  /** Informe del validador que se muestra al tocar una pieza. */
  informe?: CompatibilityReport | null
  soporte: boolean | null
  /** Fallo fatal del navegador: se muestra «Visor 3D no disponible». */
  falloWebgl: boolean
  /** Falla la carga de una pieza: la escena sigue y se recupera al quitarla. */
  falloPieza: boolean
  alFallarWebgl: () => void
  alFallarPieza: () => void
  alRecuperarPieza: () => void
  seleccion?: number | null
  alSeleccionar?: (id: number | null) => void
  calidad?: AjustesCalidad
  controles?: EstadoControlesVista
  animaciones?: boolean
  vistaActiva?: VistaCamaraId
  alRegistrarEscena?: (escena: EscenaVisor | null) => void
}

/** Renderiza el estado elegido; separado para probar cada caso sin navegador. */
export function ContenidoVisor({
  piezas,
  avisos = [],
  informe = null,
  soporte,
  falloWebgl,
  falloPieza,
  alFallarWebgl,
  alFallarPieza,
  alRecuperarPieza,
  seleccion,
  alSeleccionar,
  calidad,
  controles = CONTROLES_INICIALES,
  animaciones = true,
  vistaActiva = VISTA_INICIAL,
  alRegistrarEscena,
}: ContenidoVisorProps) {
  const vista = elegirVista(soporte, falloWebgl)
  const [seleccionInterna, setSeleccionInterna] = useState<number | null>(null)
  const seleccionEfectiva = seleccion === undefined ? seleccionInterna : seleccion
  const seleccionar = alSeleccionar ?? setSeleccionInterna
  const calidadEfectiva = useMemo(
    () => calidad ?? ajustesDelDispositivo(),
    [calidad],
  )

  useEffect(() => {
    if (
      seleccionEfectiva !== null &&
      !piezas.some((pieza) => pieza.componenteId === seleccionEfectiva)
    ) {
      seleccionar(null)
    }
  }, [piezas, seleccionEfectiva, seleccionar])

  if (vista === 'preparando') {
    return (
      <p role="status" className="rounded border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
        Preparando el visor 3D…
      </p>
    )
  }

  if (vista === 'no-disponible') {
    return <AvisoSinVisor />
  }

  if (piezas.length === 0) {
    return (
      <div className="flex min-h-80 flex-col justify-center gap-gutter-xs rounded border border-dashed border-outline bg-surface-container-low p-gutter-lg">
        <p className="text-title-md text-on-surface">Aún no hay piezas para montar</p>
        <p className="text-body-sm text-on-surface-variant">
          Elige una pieza en los espacios y el montaje aparecerá aquí.
        </p>
      </div>
    )
  }

  const excesoGpu = excesoGpuMm(informe)
  const piezaSeleccionada =
    seleccionEfectiva === null
      ? undefined
      : piezas.find((pieza) => pieza.componenteId === seleccionEfectiva)

  return (
    <div>
      <AvisosRam avisos={avisos} />
      <AvisoExcesoGpu excesoMm={excesoGpu} />
      {falloPieza ? <AvisoPiezaNoCargada /> : null}
      <LimiteVisor fallback={<AvisoSinVisor />}>
        <Suspense
          fallback={
            <p role="status" className="rounded border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
              Cargando visor 3D…
            </p>
          }
        >
          <Visor3D
            piezas={piezas}
            seleccion={seleccionEfectiva}
            calidad={calidadEfectiva}
            controles={controles}
            animaciones={animaciones}
            vistaActiva={vistaActiva}
            alFallarWebgl={alFallarWebgl}
            alFallarPieza={alFallarPieza}
            alRecuperarPieza={alRecuperarPieza}
            alSeleccionar={seleccionar}
            alRegistrarEscena={alRegistrarEscena}
          />
        </Suspense>
      </LimiteVisor>
      <DetalleCompatibilidad pieza={piezaSeleccionada} informe={informe} />
    </div>
  )
}

const TEXTO_SEVERIDAD: Record<Severity, string> = {
  error: 'text-error',
  advertencia: 'text-warning',
  no_verificable: 'text-unverified',
  informacion: 'text-on-surface-variant',
}

/** Aviso del exceso de GPU calculado por el validador. */
export function AvisoExcesoGpu({ excesoMm }: { excesoMm: number | null }) {
  const texto = textoExcesoGpu(excesoMm)
  return texto === null ? null : (
    <p
      role="status"
      className="mb-gutter-sm rounded border border-error bg-surface-container-low p-gutter-md text-body-sm text-error"
    >
      {texto}
    </p>
  )
}

/**
 * Explicación del validador para la pieza tocada.
 *
 * Solo muestra resultados de la API. Sin resultados no afirma compatibilidad:
 * dice que el validador no reporta observaciones para esa pieza.
 */
export function DetalleCompatibilidad({
  pieza,
  informe,
}: {
  pieza?: PiezaEnVisor
  informe?: CompatibilityReport | null
}) {
  if (pieza === undefined) {
    return (
      <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
        Toca una pieza del visor para ver la explicación del validador.
      </p>
    )
  }

  const titulo = pieza.nombre ?? 'Pieza seleccionada'
  const resultados = explicacionesPieza(informe, pieza.componenteId)
  const exceso =
    pieza.categoria === 'gpu' ? textoExcesoGpu(excesoGpuMm(informe)) : null

  return (
    <section
      aria-live="polite"
      className="mt-gutter-sm rounded border border-outline-variant bg-surface-container-low p-gutter-md"
    >
      <h3 className="text-title-md text-on-surface">{titulo}</h3>
      {exceso !== null ? <p className="mt-gutter-xs text-body-sm text-error">{exceso}</p> : null}
      {informe === null || informe === undefined ? (
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          Todavía no hay informe de compatibilidad. El visor no calcula compatibilidad.
        </p>
      ) : resultados.length === 0 ? (
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          El validador no reporta observaciones para esta pieza.
        </p>
      ) : (
        <ul className="mt-gutter-xs space-y-gutter-xs">
          {resultados.map((resultado, indice) => (
            <li key={`${resultado.rule}-${resultado.code}-${indice}`}>
              <p className={`text-label-sm ${TEXTO_SEVERIDAD[resultado.severity]}`}>
                {etiquetaSeveridad(resultado.severity)}
              </p>
              <p className="text-body-sm text-on-surface">{resultado.message}</p>
              {resultado.missing_data.length > 0 ? (
                <p className="text-body-sm text-unverified">
                  Para verificar esta regla falta {resultado.missing_data.join(', ')}.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * Aviso de una carga fallida. No es el aviso de WebGL: la escena sigue
 * montada con el resto de piezas y se recupera al quitar la que falló.
 */
export function AvisoPiezaNoCargada() {
  return (
    <div
      role="alert"
      className="mb-gutter-sm rounded border border-outline-variant bg-surface-container-low p-gutter-md"
    >
      <p className="text-body-sm text-on-surface">
        No se pudo cargar una pieza en el visor 3D. Quita esa pieza para recuperar la escena.
      </p>
    </div>
  )
}

/** Avisos de la RAM dibujada: dato ausente o representación incompleta. */
export function AvisosRam({ avisos }: { avisos: readonly AvisoVisor[] }) {
  if (avisos.length === 0) {
    return null
  }

  return (
    <ul
      role="status"
      className="mb-gutter-sm space-y-gutter-xs rounded border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant"
    >
      {avisos.map((aviso) => (
        <li key={aviso.tipo}>
          {aviso.tipo === 'ram-sin-datos'
            ? 'Sin datos suficientes para dibujar los módulos de RAM.'
            : `Se dibujan ${MAX_MODULOS_RAM} de ${aviso.modulos} módulos de RAM. La representación está incompleta.`}
        </li>
      ))}
    </ul>
  )
}

/** Mensaje único cuando el navegador no puede mostrar el visor 3D. */
export function AvisoSinVisor() {
  return (
    <div
      role="alert"
      className="rounded border border-outline-variant bg-surface-container-low p-gutter-md"
    >
      <p className="text-title-md text-on-surface">Visor 3D no disponible</p>
      <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
        Tu navegador no puede mostrar el visor 3D. El resto de la aplicación funciona igual.
      </p>
    </div>
  )
}

/** Si el módulo 3D falla al cargar, muestra el mismo aviso, sin vista alternativa. */
class LimiteVisor extends Component<{ children: ReactNode; fallback: ReactNode }, { fallo: boolean }> {
  state = { fallo: false }

  static getDerivedStateFromError() {
    return { fallo: true }
  }

  render() {
    return this.state.fallo ? this.props.fallback : this.props.children
  }
}
