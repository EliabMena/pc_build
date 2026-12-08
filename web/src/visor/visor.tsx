/**
 * Entrada del visor 3D (spec 4.1).
 *
 * El servidor solo muestra un estado de preparación: `three` y los modelos se
 * cargan en el navegador cuando el usuario abre la vista. Sin WebGL, si el
 * módulo no carga o si el renderizador falla al iniciar, se muestra la lista
 * 2D con las piezas.
 */
import { Component, Suspense, lazy, useCallback, useEffect, useState, type ReactNode } from 'react'
import type { ClaveModelo } from './registro'
import { puedeMostrar3d } from './soporte'
import { Vista2D, type PiezaLista } from './vista-2d'

const Visor3D = lazy(() => import('./visor-3d'))

interface VisorProps {
  clave: ClaveModelo
  piezas: readonly PiezaLista[]
}

/** Vista que corresponde mostrar según el soporte y el inicio del visor. */
export type VistaVisor = 'preparando' | '2d' | '3d'

/** Un fallo al iniciar el renderizador también cae a la alternativa 2D. */
export function elegirVista(soporte: boolean | null, fallo3d: boolean): VistaVisor {
  if (soporte === null) {
    return 'preparando'
  }
  if (!soporte || fallo3d) {
    return '2d'
  }
  return '3d'
}

export function Visor({ clave, piezas }: VisorProps) {
  const [soporte, setSoporte] = useState<boolean | null>(null)
  const [fallo3d, setFallo3d] = useState(false)

  useEffect(() => {
    setSoporte(puedeMostrar3d())
  }, [])

  const alFallar3d = useCallback(() => setFallo3d(true), [])

  return (
    <ContenidoVisor
      clave={clave}
      piezas={piezas}
      soporte={soporte}
      fallo3d={fallo3d}
      alFallar3d={alFallar3d}
    />
  )
}

interface ContenidoVisorProps extends VisorProps {
  soporte: boolean | null
  fallo3d: boolean
  alFallar3d: () => void
}

/** Renderiza la vista elegida; separado para probar cada estado sin navegador. */
export function ContenidoVisor({ clave, piezas, soporte, fallo3d, alFallar3d }: ContenidoVisorProps) {
  const vista = elegirVista(soporte, fallo3d)

  if (vista === 'preparando') {
    return (
      <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
        Preparando el visor 3D…
      </p>
    )
  }

  if (vista === '2d') {
    return <Vista2D piezas={piezas} />
  }

  return (
    <LimiteVisor fallback={<Vista2D piezas={piezas} />}>
      <Suspense
        fallback={
          <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
            Cargando visor 3D…
          </p>
        }
      >
        <Visor3D clave={clave} alFallar={alFallar3d} />
      </Suspense>
    </LimiteVisor>
  )
}

/** Si el módulo 3D falla al cargar, conserva la alternativa 2D. */
class LimiteVisor extends Component<{ children: ReactNode; fallback: ReactNode }, { fallo: boolean }> {
  state = { fallo: false }

  static getDerivedStateFromError() {
    return { fallo: true }
  }

  render() {
    return this.state.fallo ? this.props.fallback : this.props.children
  }
}
