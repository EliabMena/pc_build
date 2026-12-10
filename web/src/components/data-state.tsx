/** Estados visibles de carga, vacío y error (spec 3.1). */
import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { mensajeDeError } from '../api/errors'
import { Icono } from './icon'
import { claseBotonSecundario } from './ui'

/** Indicador de carga con texto para lectores de pantalla. */
export function EstadoCargando({ mensaje = 'Cargando…' }: { mensaje?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-gutter-sm rounded border border-outline-variant bg-surface-container-low p-gutter-xl text-body-sm text-on-surface-variant"
    >
      <span
        aria-hidden="true"
        className="size-5 animate-spin rounded-full border-2 border-outline-variant border-t-primary"
      />
      <span>{mensaje}</span>
    </div>
  )
}

interface PanelErrorProps {
  error: unknown
  alReintentar?: () => void
}

/** Panel de error sin detalle técnico, con acción de reintento. */
export function PanelError({ error, alReintentar }: PanelErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-gutter-sm rounded border border-error border-l-2 bg-error-container p-gutter-md text-on-error-container sm:flex-row sm:items-center"
    >
      <Icono nombre="error" className="size-6 shrink-0" />
      <p className="flex-1 text-body-sm">{mensajeDeError(error)}</p>
      {alReintentar !== undefined ? (
        <button type="button" className={claseBotonSecundario} onClick={alReintentar}>
          Reintentar
        </button>
      ) : null}
    </div>
  )
}

interface EstadoVacioProps {
  titulo: string
  detalle: string
  accion?: ReactNode
}

/** Estado vacío: qué pasó y qué puede hacer la persona. */
export function EstadoVacio({ titulo, detalle, accion }: EstadoVacioProps) {
  return (
    <div className="flex flex-col items-start gap-gutter-sm rounded border border-dashed border-outline bg-surface-container-low p-gutter-lg">
      <Icono nombre="info" className="size-6 text-on-surface-variant" />
      <p className="text-title-md text-on-surface">{titulo}</p>
      <p className="text-body-sm text-on-surface-variant">{detalle}</p>
      {accion}
    </div>
  )
}

interface ConsultaProps<T> {
  consulta: UseQueryResult<T, Error>
  mensajeCarga?: string
  children: (datos: T) => ReactNode
}

/**
 * Renderiza los tres estados de una consulta.
 *
 * La pantalla decide cómo representar el vacío dentro de `children` para que
 * el mensaje tenga sentido en su contexto.
 */
export function Consulta<T>({ consulta, mensajeCarga, children }: ConsultaProps<T>) {
  if (consulta.isPending) {
    return <EstadoCargando mensaje={mensajeCarga} />
  }
  if (consulta.isError) {
    return <PanelError error={consulta.error} alReintentar={() => void consulta.refetch()} />
  }
  if (consulta.data === undefined) {
    return <EstadoCargando mensaje={mensajeCarga} />
  }
  return <>{children(consulta.data)}</>
}
