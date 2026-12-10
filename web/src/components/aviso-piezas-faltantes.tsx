/**
 * Aviso de piezas faltantes del panel de FPS (ui-review).
 *
 * Solo nombra las categorías que la API informa como faltantes. No supone
 * compatibilidad ni completa datos: ofrece elegir la pieza o terminar la
 * configuración en el armador.
 */
import { nombreCategoria, type Categoria } from '../lib/categories'
import { textoPiezasFaltantes } from '../lib/fps'
import { Icono } from './icon'
import { claseBotonSecundario } from './ui'

export interface AvisoPiezasFaltantesProps {
  faltantes: readonly Categoria[]
}

/** Resume qué falta y abre el camino para completarlo. */
export function AvisoPiezasFaltantes({ faltantes }: AvisoPiezasFaltantesProps) {
  if (faltantes.length === 0) {
    return null
  }

  return (
    <div className="flex flex-col gap-gutter-sm rounded border border-dashed border-outline bg-surface-container-low p-gutter-md">
      <p className="flex items-center gap-gutter-xs text-label-lg text-on-surface">
        <Icono nombre="warning" className="size-4 shrink-0 text-warning" />
        Faltan piezas para estimar los FPS
      </p>
      <p className="text-body-sm text-on-surface-variant">
        Falta:{' '}
        <strong className="font-semibold text-on-surface">
          {textoPiezasFaltantes(faltantes)}
        </strong>
        . Complétalas en el armador para que la API pueda estimar el rendimiento.
      </p>
      <ul className="flex flex-wrap gap-gutter-xs">
        {faltantes.map((categoria) => (
          <li key={categoria}>
            <a
              href={`/catalogo?categoria=${categoria}`}
              className="inline-flex min-h-11 items-center rounded border border-outline-variant bg-surface-container-lowest px-gutter-md text-label-lg text-on-surface"
            >
              Elegir {nombreCategoria(categoria)}
            </a>
          </li>
        ))}
      </ul>
      <a href="/armador" className={`${claseBotonSecundario} self-start`}>
        Completar en el armador
      </a>
    </div>
  )
}
