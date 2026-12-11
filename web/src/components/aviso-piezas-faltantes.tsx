/**
 * Aviso de piezas faltantes del panel de FPS (ui-review).
 *
 * Solo nombra las categorías que la API informa como faltantes. La acción
 * para completarlas vive una sola vez en el riel de la pantalla; este aviso
 * no agrega enlaces que compitan con ella.
 */
import type { Categoria } from '../lib/categories'
import { textoPiezasFaltantes } from '../lib/fps'
import { Icono } from './icon'

export interface AvisoPiezasFaltantesProps {
  faltantes: readonly Categoria[]
}

/** Resume qué falta sin ofrecer acciones duplicadas. */
export function AvisoPiezasFaltantes({ faltantes }: AvisoPiezasFaltantesProps) {
  if (faltantes.length === 0) {
    return null
  }

  return (
    <div className="flex flex-col gap-gutter-xs border-l-2 border-warning bg-warning-container p-gutter-md text-on-warning-container">
      <p className="flex items-center gap-gutter-xs text-label-lg">
        <Icono nombre="warning" className="size-4 shrink-0" />
        Faltan piezas para estimar los FPS
      </p>
      <p className="text-body-sm">
        Falta:{' '}
        <strong className="font-semibold">{textoPiezasFaltantes(faltantes)}</strong>. La API no
        puede estimar el rendimiento hasta completarlas en el armador.
      </p>
    </div>
  )
}
