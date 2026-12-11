/**
 * Estado vacío de Comparar (ui-review).
 *
 * Presenta dos caminos concretos, en orden: crear una configuración o pegar
 * enlaces de configuraciones ya guardadas. La entrada de enlaces es la misma
 * que usa el resto de la pantalla.
 */
import type { ReactNode } from 'react'
import { AgregarPorEnlace } from './agregar-por-enlace'
import { Icono } from './icon'

export interface EstadoVacioComparacionProps {
  alAgregar: (ids: string[]) => void
  accionCrear: ReactNode
}

/** Secuencia clara para empezar una comparación sin configuraciones. */
export function EstadoVacioComparacion({
  alAgregar,
  accionCrear,
}: EstadoVacioComparacionProps) {
  return (
    <section className="flex flex-col gap-gutter-md rounded border border-dashed border-outline bg-surface-container-low p-gutter-lg">
      <div className="flex items-start gap-gutter-sm">
        <Icono nombre="info" className="mt-gutter-xs size-6 shrink-0 text-on-surface-variant" />
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="text-title-md text-on-surface">Compara configuraciones guardadas</h2>
          <p className="text-body-sm text-on-surface-variant">
            No hay configuraciones en esta comparación. Elige uno de los dos caminos para
            empezar.
          </p>
        </div>
      </div>

      <ol className="grid gap-gutter-md lg:grid-cols-2">
        <li className="flex flex-col gap-gutter-sm border-t border-outline pt-gutter-sm">
          <p className="font-mono text-label-sm tracking-widest text-on-surface-variant uppercase">
            01 — Crear una configuración
          </p>
          <p className="text-body-sm text-on-surface-variant">
            Arma una PC en el armador y guarda su enlace público.
          </p>
          {accionCrear}
        </li>
        <li className="flex flex-col gap-gutter-sm border-t border-outline pt-gutter-sm">
          <p className="font-mono text-label-sm tracking-widest text-on-surface-variant uppercase">
            02 — Pegar enlaces guardados
          </p>
          <p className="text-body-sm text-on-surface-variant">
            Usa enlaces de configuraciones que ya estén guardadas.
          </p>
          <AgregarPorEnlace
            alAgregar={alAgregar}
            compacto
            etiqueta="Enlaces guardados"
            textoBoton="Agregar a la comparación"
          />
        </li>
      </ol>
    </section>
  )
}
