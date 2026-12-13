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
    <section className="grid border border-outline-variant bg-surface-container-lowest lg:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="flex items-start gap-gutter-sm border-b border-outline-variant bg-surface-container-low p-gutter-md lg:border-r lg:border-b-0">
        <Icono nombre="info" className="mt-gutter-xs size-5 shrink-0 text-on-surface-variant" />
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="text-title-md text-on-surface">Compara configuraciones guardadas</h2>
          <p className="text-body-sm text-on-surface-variant">
            No hay configuraciones en esta comparación. Elige uno de los dos caminos para
            empezar.
          </p>
        </div>
      </div>

      <ol className="grid min-w-0 md:grid-cols-2">
        <li className="flex flex-col items-start gap-gutter-sm border-b border-outline-variant p-gutter-lg md:border-r md:border-b-0">
          <p className="text-title-md text-on-surface">
            <span aria-hidden="true" className="mr-gutter-sm font-mono text-label-sm text-on-surface-variant">01</span>
            Crear una configuración
          </p>
          <p className="text-body-sm text-on-surface-variant">
            Arma una PC en el armador y guarda su enlace público.
          </p>
          {accionCrear}
        </li>
        <li className="flex min-w-0 flex-col gap-gutter-sm p-gutter-lg">
          <p className="text-title-md text-on-surface">
            <span aria-hidden="true" className="mr-gutter-sm font-mono text-label-sm text-on-surface-variant">02</span>
            Pegar enlaces guardados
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
