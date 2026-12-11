/** Encabezado común de las pantallas (spec 3.1). */
import type { ReactNode } from 'react'

interface PageHeaderProps {
  eyebrow?: string
  titulo: string
  descripcion: string
  acciones?: ReactNode
  /** Cabecera reducida para pantallas de consulta como el dashboard. */
  compacta?: boolean
}

export function PageHeader({
  eyebrow,
  titulo,
  descripcion,
  acciones,
  compacta = false,
}: PageHeaderProps) {
  return (
    <div
      className={`flex flex-col gap-gutter-md sm:flex-row sm:items-end sm:justify-between ${
        compacta ? 'pb-gutter-lg' : 'pb-gutter-xl'
      }`}
    >
      <div className={compacta ? 'max-w-3xl' : 'max-w-2xl'}>
        {eyebrow !== undefined ? (
          <p className="mb-gutter-xs text-label-sm tracking-widest text-on-surface-variant uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1
          className={
            compacta
              ? 'text-headline-md text-on-surface'
              : 'text-headline-lg-mobile text-on-surface md:text-headline-lg'
          }
        >
          {titulo}
        </h1>
        <p
          className={
            compacta
              ? 'mt-gutter-xs text-body-sm text-on-surface-variant'
              : 'mt-gutter-sm text-body-md text-on-surface-variant'
          }
        >
          {descripcion}
        </p>
      </div>
      {acciones !== undefined ? (
        <div className="flex flex-wrap items-center gap-gutter-sm">{acciones}</div>
      ) : null}
    </div>
  )
}
