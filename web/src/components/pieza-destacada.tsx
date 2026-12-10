/**
 * Pieza destacada de Inicio (ui-review).
 *
 * Muestra nombre, precio y las especificaciones clave que ya entrega la API.
 * Si la fuente no trae datos, no se dibuja la lista: nunca se inventa un valor
 * para distinguir dos piezas con el mismo nombre.
 */
import type { components } from '../api/schema'
import { formatearPrecio } from '../lib/format'
import { EspecificacionesClave } from './especificaciones-clave'
import { claseTarjeta } from './ui'

type ComponentSummary = components['schemas']['ComponentSummary']

export interface PiezaDestacadaProps {
  pieza: ComponentSummary
}

/** Ficha compacta con los datos reales que distinguen una pieza de otra. */
export function PiezaDestacada({ pieza }: PiezaDestacadaProps) {
  return (
    <article className={`${claseTarjeta} flex h-full flex-col gap-gutter-sm`}>
      <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
        {pieza.brand}
      </p>
      <h3 className="text-title-md text-on-surface">{pieza.name}</h3>
      <EspecificacionesClave specs={pieza.key_specs} />
      <p className="mt-auto text-body-md text-on-surface tabular-nums">
        {formatearPrecio(pieza.reference_price)}
      </p>
    </article>
  )
}
