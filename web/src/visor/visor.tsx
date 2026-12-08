/**
 * Entrada del visor 3D (spec 4.1).
 *
 * El servidor solo muestra un estado de preparación: `three` y los modelos se
 * cargan en el navegador cuando el usuario abre la vista. Sin WebGL, o si el
 * módulo no carga, se muestra la lista 2D con las piezas.
 */
import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import type { ClaveModelo } from './registro'
import { puedeMostrar3d } from './soporte'
import { Vista2D, type PiezaLista } from './vista-2d'

const Visor3D = lazy(() => import('./visor-3d'))

interface VisorProps {
  clave: ClaveModelo
  piezas: readonly PiezaLista[]
}

export function Visor({ clave, piezas }: VisorProps) {
  const [soporte, setSoporte] = useState<boolean | null>(null)

  useEffect(() => {
    setSoporte(puedeMostrar3d())
  }, [])

  if (soporte === null) {
    return (
      <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
        Preparando el visor 3D…
      </p>
    )
  }

  if (!soporte) {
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
        <Visor3D clave={clave} />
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
