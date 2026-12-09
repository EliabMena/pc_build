/** Filtros activos del catálogo, con objetivos táctiles de 44 px (revisión UI, lote 1). */
import { Icono } from './icon'
import { claseInsignia } from './ui'

interface FiltrosActivosProps<Clave extends string> {
  chips: Array<{ clave: Clave; etiqueta: string }>
  alQuitar: (clave: Clave) => void
}

export function FiltrosActivos<Clave extends string>({
  chips,
  alQuitar,
}: FiltrosActivosProps<Clave>) {
  if (chips.length === 0) {
    return null
  }

  return (
    <ul aria-label="Filtros activos" className="flex flex-wrap gap-gutter-sm">
      {chips.map((chip) => (
        <li key={chip.clave}>
          <button
            type="button"
            onClick={() => alQuitar(chip.clave)}
            className={`${claseInsignia} min-h-11 border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high`}
            aria-label={`Quitar filtro ${chip.etiqueta}`}
          >
            {chip.etiqueta}
            <Icono nombre="close" className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  )
}
