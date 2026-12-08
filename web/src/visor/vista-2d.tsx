/**
 * Vista alternativa 2D del visor (spec 4.1).
 *
 * Se usa cuando el navegador no puede crear un contexto WebGL: muestra las
 * piezas con su ícono para que el resto de la aplicación siga funcionando.
 */
import { CATEGORIAS, nombreCategoria, type Categoria } from '../lib/categories'
import { Icono } from '../components/icon'

/** Pieza que se muestra en la lista 2D. */
export interface PiezaLista {
  nombre: string
  categoria: Categoria
}

interface Vista2DProps {
  piezas: readonly PiezaLista[]
}

export function Vista2D({ piezas }: Vista2DProps) {
  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md">
      <p className="text-body-sm text-on-surface-variant">
        Tu navegador no puede mostrar la vista 3D. Aquí tienes la lista de piezas de la
        configuración.
      </p>
      {piezas.length === 0 ? (
        <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
          Todavía no elegiste piezas.
        </p>
      ) : (
        <ul aria-label="Piezas de la configuración en vista 2D" className="mt-gutter-sm flex flex-col gap-gutter-xs">
          {piezas.map((pieza, indice) => {
            const categoria = CATEGORIAS.find((item) => item.id === pieza.categoria)
            return (
              <li
                key={`${pieza.categoria}-${pieza.nombre}-${indice}`}
                className="flex items-center gap-gutter-sm rounded-lg bg-surface-container px-gutter-sm py-gutter-xs"
              >
                <Icono nombre={categoria?.icono ?? 'box'} className="size-5 shrink-0 text-on-surface-variant" />
                <div className="min-w-0">
                  <p className="text-body-md text-on-surface">{pieza.nombre}</p>
                  <p className="text-label-sm text-on-surface-variant">
                    {nombreCategoria(pieza.categoria)}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
