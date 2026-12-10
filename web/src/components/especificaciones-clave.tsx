/**
 * Especificaciones clave de una tarjeta del catálogo (ui-review).
 *
 * Reutiliza `especificacionesClave`, que ya omite los valores vacíos y limita
 * la cantidad. Sin datos no se dibuja nada: la tarjeta nunca deja filas vacías.
 */
import type { components } from '../api/schema'
import { especificacionesClave } from '../lib/key-specs'

type KeySpec = components['schemas']['KeySpec']

export interface EspecificacionesClaveProps {
  specs: readonly KeySpec[] | null | undefined
}

/** Lista compacta de etiqueta y valor para las tarjetas del catálogo. */
export function EspecificacionesClave({ specs }: EspecificacionesClaveProps) {
  const filas = especificacionesClave(specs)
  if (filas.length === 0) {
    return null
  }

  return (
    <dl
      aria-label="Especificaciones clave"
      className="flex flex-col gap-gutter-xs border-t border-outline-variant pt-gutter-sm"
    >
      {filas.map((fila) => (
        <div key={fila.campo} className="flex items-baseline justify-between gap-gutter-sm">
          <dt className="shrink-0 text-label-sm tracking-wide text-on-surface-variant uppercase">
            {fila.etiqueta}
          </dt>
          <dd className="min-w-0 text-right font-mono text-mono-sm break-words text-on-surface tabular-nums">
            {fila.valor}
          </dd>
        </div>
      ))}
    </dl>
  )
}
