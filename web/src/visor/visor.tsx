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
  MAX_MODULOS_RAM,
  resolverVisor,
  type AvisoVisor,
  type PiezaConfiguracion,
  type PiezaEnVisor,
} from './configuracion'
import { puedeMostrar3d } from './soporte'

const Visor3D = lazy(() => import('./visor-3d'))

interface VisorProps {
  /** Piezas de la configuración en curso; cada una aporta su `model_key`. */
  piezas: readonly PiezaConfiguracion[]
}

/** Vista que corresponde mostrar según el soporte y el inicio del visor. */
export type VistaVisor = 'preparando' | 'no-disponible' | '3d'

/** Sin WebGL o con fallo del renderizador, el visor no se muestra. */
export function elegirVista(soporte: boolean | null, fallo3d: boolean): VistaVisor {
  if (soporte === null) {
    return 'preparando'
  }
  if (!soporte || fallo3d) {
    return 'no-disponible'
  }
  return '3d'
}

export function Visor({ piezas }: VisorProps) {
  const [soporte, setSoporte] = useState<boolean | null>(null)
  const [fallo3d, setFallo3d] = useState(false)

  useEffect(() => {
    setSoporte(puedeMostrar3d())
  }, [])

  const alFallar3d = useCallback(() => setFallo3d(true), [])
  const resolucion = resolverVisor(piezas)

  return (
    <ContenidoVisor
      piezas={resolucion.piezas}
      avisos={resolucion.avisos}
      soporte={soporte}
      fallo3d={fallo3d}
      alFallar3d={alFallar3d}
    />
  )
}

interface ContenidoVisorProps {
  piezas: readonly PiezaEnVisor[]
  /** Avisos de representación de la RAM; no declaran compatibilidad. */
  avisos?: readonly AvisoVisor[]
  soporte: boolean | null
  fallo3d: boolean
  alFallar3d: () => void
}

/** Renderiza el estado elegido; separado para probar cada caso sin navegador. */
export function ContenidoVisor({ piezas, avisos = [], soporte, fallo3d, alFallar3d }: ContenidoVisorProps) {
  const vista = elegirVista(soporte, fallo3d)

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

  return (
    <div>
      <AvisosRam avisos={avisos} />
      <LimiteVisor fallback={<AvisoSinVisor />}>
        <Suspense
          fallback={
            <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
              Cargando visor 3D…
            </p>
          }
        >
          <Visor3D piezas={piezas} alFallar={alFallar3d} />
        </Suspense>
      </LimiteVisor>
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
