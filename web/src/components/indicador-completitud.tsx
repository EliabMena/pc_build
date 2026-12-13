/**
 * Indicador de completitud de datos de una pieza (ui-review).
 *
 * Solo dibuja lo que publica la API en `completeness`: un segmento cuadrado
 * por campo requerido y el conteo `N/M`. Los segmentos son decorativos; el
 * texto para lectores de pantalla explica el significado.
 */
import type { components } from '../api/schema'

type Completeness = components['schemas']['Completeness']

export interface IndicadorCompletitudProps {
  completeness: Completeness | null | undefined
}

/** Segmentos de 6 px y conteo de campos requeridos presentes. */
export function IndicadorCompletitud({ completeness }: IndicadorCompletitudProps) {
  if (completeness === null || completeness === undefined) {
    return null
  }

  const total = Math.max(0, Math.trunc(completeness.total))
  if (total === 0) {
    return null
  }
  const present = Math.min(total, Math.max(0, Math.trunc(completeness.present)))

  return (
    <span className="inline-flex items-center gap-gutter-xs font-mono text-label-sm tabular-nums">
      <span className="sr-only">
        Completitud de datos: {present} de {total} campos requeridos presentes
      </span>
      <span aria-hidden="true" className="flex items-center gap-px">
        {Array.from({ length: total }, (_, indice) => (
          <span
            key={indice}
            className={
              indice < present
                ? 'block size-1.5 bg-accent'
                : 'block size-1.5 border border-current'
            }
          />
        ))}
      </span>
      <span aria-hidden="true">
        {present}/{total}
      </span>
    </span>
  )
}
