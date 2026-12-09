/**
 * Entrada del visor 3D (specs 4.1 y 4.3).
 *
 * El servidor solo muestra un estado de preparación: `three` y los modelos se
 * cargan en el navegador cuando el usuario abre la vista. El visor es siempre
 * 3D; sin WebGL o si el renderizador falla, se informa «Visor 3D no disponible»
 * y no se dibuja una vista alternativa ni se simula compatibilidad.
 *
 * El visor observa la configuración del armador y no guarda estado propio de
 * qué piezas hay: cada cambio en la lista vuelve a resolver los modelos.
 */
import { Component, Suspense, lazy, useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  type CompatibilityReport,
  type Severity,
  etiquetaSeveridad,
} from '../lib/compatibilidad'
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

const Visor3D = lazy(() => import('./visor-3d'))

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

export function Visor({ piezas, informe = null }: VisorProps) {
  const [soporte, setSoporte] = useState<boolean | null>(null)
  // Fallo real del renderizador: WebGL no puede mostrarse y no hay reintento.
  const [falloWebgl, setFalloWebgl] = useState(false)
  // Fallo de carga de una pieza: es recuperable y no desmonta la escena.
  const [falloPieza, setFalloPieza] = useState(false)

  useEffect(() => {
    setSoporte(puedeMostrar3d())
  }, [])

  const alFallarWebgl = useCallback(() => setFalloWebgl(true), [])
  const alFallarPieza = useCallback(() => setFalloPieza(true), [])
  const alRecuperarPieza = useCallback(() => setFalloPieza(false), [])
  const resolucion = resolverVisor(piezas)
  const compatibles = aplicarCompatibilidad(resolucion.piezas, informe)

  return (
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
    />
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
}: ContenidoVisorProps) {
  const vista = elegirVista(soporte, falloWebgl)
  const [seleccion, setSeleccion] = useState<number | null>(null)

  useEffect(() => {
    if (
      seleccion !== null &&
      !piezas.some((pieza) => pieza.componenteId === seleccion)
    ) {
      setSeleccion(null)
    }
  }, [piezas, seleccion])

  if (vista === 'preparando') {
    return (
      <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
        Preparando el visor 3D…
      </p>
    )
  }

  if (vista === 'no-disponible') {
    return <AvisoSinVisor />
  }

  const excesoGpu = excesoGpuMm(informe)
  const piezaSeleccionada =
    seleccion === null
      ? undefined
      : piezas.find((pieza) => pieza.componenteId === seleccion)

  return (
    <div>
      <AvisosRam avisos={avisos} />
      <AvisoExcesoGpu excesoMm={excesoGpu} />
      {falloPieza ? <AvisoPiezaNoCargada /> : null}
      <LimiteVisor fallback={<AvisoSinVisor />}>
        <Suspense
          fallback={
            <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
              Cargando visor 3D…
            </p>
          }
        >
          <Visor3D
            piezas={piezas}
            seleccion={seleccion}
            alFallarWebgl={alFallarWebgl}
            alFallarPieza={alFallarPieza}
            alRecuperarPieza={alRecuperarPieza}
            alSeleccionar={setSeleccion}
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
      className="mb-gutter-sm rounded-xl border border-error bg-surface-container-low p-gutter-md text-body-sm text-error"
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
      className="mt-gutter-sm rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md"
    >
      <h3 className="text-title-sm text-on-surface">{titulo}</h3>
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
      className="mb-gutter-sm rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md"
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
      className="mb-gutter-sm space-y-gutter-xs rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant"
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
      className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md"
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
