/**
 * Modelo 3D individual de una pieza del catálogo.
 *
 * Envuelve el visor 3D perezoso para que `three` nunca entre en el servidor:
 * aquí solo se decide la clave del modelo a partir del `model_key` de la API
 * (con el genérico de la categoría como respaldo) y se muestran los estados
 * autorizados. Sin WebGL se avisa «Visor 3D no disponible»; no hay vista 2D.
 */
import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Categoria } from '../lib/categories'
import { medidasDeEspecificaciones, type MedidasPieza } from './dimensiones'
import { etiquetaModelo, resolverClave, type ClaveModelo } from './registro'
import { puedeMostrar3d } from './soporte'
import { AvisoSinVisor, elegirVista } from './visor'

const VisorPieza3D = lazy(() => import('./visor-pieza-3d'))

/** Modelo y etiqueta que corresponden a una pieza, con genérico de su categoría. */
export function modeloDePieza(
  categoria: Categoria,
  modelKey?: string | null,
): { clave: ClaveModelo; etiqueta: string } {
  const clave = resolverClave(modelKey, categoria)
  return { clave, etiqueta: etiquetaModelo(clave) }
}

export interface VisorPiezaProps {
  /** Categoría de la pieza; decide el modelo genérico si falta la clave. */
  categoria: Categoria
  /** `model_key` que publica la API; el visor no inventa uno. */
  modelKey?: string | null
  /** Especificaciones de la API que escalan el modelo (GPU, placa, cooler). */
  specs?: unknown
  /** Nombre del producto, solo para la etiqueta accesible del panel. */
  nombre: string
}

export function VisorPieza({ categoria, modelKey, specs, nombre }: VisorPiezaProps) {
  const [soporte, setSoporte] = useState<boolean | null>(null)
  const [falloWebgl, setFalloWebgl] = useState(false)

  useEffect(() => {
    setSoporte(puedeMostrar3d())
  }, [])

  const alFallarWebgl = useCallback(() => setFalloWebgl(true), [])
  const modelo = useMemo(
    () => modeloDePieza(categoria, modelKey),
    [categoria, modelKey],
  )
  const medidas = useMemo(
    () => medidasDeEspecificaciones(categoria, specs),
    [categoria, specs],
  )

  return (
    <ContenidoVisorPieza
      soporte={soporte}
      falloWebgl={falloWebgl}
      categoria={categoria}
      clave={modelo.clave}
      etiqueta={modelo.etiqueta}
      medidas={medidas}
      nombre={nombre}
      alFallarWebgl={alFallarWebgl}
    />
  )
}

export interface ContenidoVisorPiezaProps {
  soporte: boolean | null
  falloWebgl: boolean
  categoria: Categoria
  clave: ClaveModelo
  etiqueta: string
  medidas?: MedidasPieza
  nombre: string
  alFallarWebgl: () => void
}

/** Renderiza el estado elegido; separado para probarlo sin navegador. */
export function ContenidoVisorPieza({
  soporte,
  falloWebgl,
  categoria,
  clave,
  etiqueta,
  medidas,
  nombre,
  alFallarWebgl,
}: ContenidoVisorPiezaProps) {
  const vista = elegirVista(soporte, falloWebgl)

  if (vista === 'preparando') {
    return (
      <p
        role="status"
        className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant"
      >
        Preparando el visor 3D…
      </p>
    )
  }

  if (vista === 'no-disponible') {
    return <AvisoSinVisor />
  }

  return (
    <section aria-label={`Modelo 3D de ${nombre}`} className="flex flex-col gap-gutter-xs">
      <LimitePieza fallback={<AvisoSinVisor />}>
        <Suspense
          fallback={
            <p
              role="status"
              className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant"
            >
              Cargando modelo 3D…
            </p>
          }
        >
          <VisorPieza3D
            clave={clave}
            categoria={categoria}
            medidas={medidas}
            alFallarWebgl={alFallarWebgl}
          />
        </Suspense>
      </LimitePieza>
      <p className="text-body-sm text-on-surface-variant">
        Modelo 3D del tipo de pieza: {etiqueta}. No representa el producto exacto.
      </p>
    </section>
  )
}

/** Si el módulo 3D falla al cargar, muestra el mismo aviso, sin vista alternativa. */
class LimitePieza extends Component<{ children: ReactNode; fallback: ReactNode }, { fallo: boolean }> {
  state = { fallo: false }

  static getDerivedStateFromError() {
    return { fallo: true }
  }

  render() {
    return this.state.fallo ? this.props.fallback : this.props.children
  }
}
