/**
 * Recuperación de la comparación cuando un enlace guardado falla (spec 3.6).
 *
 * Un enlace inexistente no puede dejar la pantalla bloqueada: siempre se
 * pueden quitar configuraciones y pegar el enlace corregido.
 */
import type { ReactNode } from 'react'
import { AgregarPorEnlace } from './agregar-por-enlace'
import { PanelError } from './data-state'
import { Icono } from './icon'
import { claseBotonSecundario } from './ui'

interface AccionesComparacionProps {
  ids: readonly string[]
  maximo: number
  alQuitar: (id: string) => void
  alAgregar: (ids: string[]) => void
  children?: ReactNode
}

/** Quitar configuraciones y agregar otras por enlace. */
export function AccionesComparacion({
  ids,
  maximo,
  alQuitar,
  alAgregar,
  children,
}: AccionesComparacionProps) {
  return (
    <div className="flex flex-wrap items-center gap-gutter-sm">
      {ids.map((id, indice) => (
        <button
          key={id}
          type="button"
          className={claseBotonSecundario}
          onClick={() => alQuitar(id)}
        >
          Quitar configuración {indice + 1}
        </button>
      ))}
      {children}
      {ids.length < maximo ? (
        <div className="w-full max-w-xl border-t border-outline-variant pt-gutter-sm">
          <AgregarPorEnlace compacto alAgregar={alAgregar} />
        </div>
      ) : null}
    </div>
  )
}

interface RecuperacionComparacionProps {
  ids: readonly string[]
  maximo: number
  fallida?: number
  error: unknown
  alQuitar: (id: string) => void
  alAgregar: (ids: string[]) => void
  alReintentar: () => void
}

/** Panel de error con las acciones para quitar o corregir el enlace. */
export function RecuperacionComparacion({
  ids,
  maximo,
  fallida,
  error,
  alQuitar,
  alAgregar,
  alReintentar,
}: RecuperacionComparacionProps) {
  const detalle =
    fallida === undefined
      ? 'Revisa los enlaces: quita el que no esté disponible o pega de nuevo el enlace correcto.'
      : `La configuración ${fallida + 1} no está disponible. Quítala o pega de nuevo su enlace.`

  return (
    <div className="flex flex-col gap-gutter-md">
      <PanelError error={error} alReintentar={alReintentar} />
      <div className="flex items-start gap-gutter-sm rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
        <Icono nombre="info" className="mt-gutter-xs size-5 shrink-0" />
        <p>{detalle}</p>
      </div>
      <AccionesComparacion
        ids={ids}
        maximo={maximo}
        alQuitar={alQuitar}
        alAgregar={alAgregar}
      />
    </div>
  )
}
