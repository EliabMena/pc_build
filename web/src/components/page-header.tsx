/** Encabezado común de las pantallas (spec 3.1). */
import type { ReactNode } from 'react'

interface PageHeaderProps {
  eyebrow?: string
  titulo: string
  descripcion: string
  acciones?: ReactNode
}

export function PageHeader({ eyebrow, titulo, descripcion, acciones }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-gutter-md pb-gutter-xl sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {eyebrow !== undefined ? (
          <p className="mb-gutter-xs text-label-sm tracking-widest text-on-surface-variant uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">{titulo}</h1>
        <p className="mt-gutter-sm text-body-md text-on-surface-variant">{descripcion}</p>
      </div>
      {acciones !== undefined ? (
        <div className="flex flex-wrap items-center gap-gutter-sm">{acciones}</div>
      ) : null}
    </div>
  )
}
