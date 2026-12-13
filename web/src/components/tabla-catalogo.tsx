import type { components } from '../api/schema'
import type { FiltrosUrlCatalogo, OrdenCatalogo } from '../lib/catalog-filters'
import { formatearPrecio } from '../lib/format'
import { etiquetaVeredicto, type VeredictoCandidato } from '../lib/compatibilidad'
import { EspecificacionesClave } from './especificaciones-clave'
import { Icono } from './icon'
import { IndicadorCompletitud } from './indicador-completitud'

type Pieza = components['schemas']['ComponentSummary']

interface TablaCatalogoProps {
  piezas: readonly Pieza[]
  filtros: FiltrosUrlCatalogo
  alOrdenar: (valor: string) => void
  alPrevisualizar: (id: number) => void
  alAbrir: (id: number) => void
  compatibles: boolean
  veredictos: ReadonlyMap<number, VeredictoCandidato>
}

/** La API ordena el catálogo completo; la tabla no reordena una página aislada. */
export function TablaCatalogo({
  piezas, filtros, alOrdenar, alPrevisualizar, alAbrir, compatibles, veredictos,
}: TablaCatalogoProps) {
  const orden = filtros.orden ?? 'name'
  const direccion = filtros.dir ?? 'asc'
  function cabecera(campo: OrdenCatalogo, etiqueta: string) {
    const activa = orden === campo
    return (
      <th
        scope="col"
        aria-sort={activa ? (direccion === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={campo === 'price' ? 'text-right' : 'text-left'}
      >
        <button
          type="button"
          aria-label={`Ordenar por ${campo === 'price' ? 'precio' : 'nombre'}`}
          className="inline-flex min-h-11 items-center gap-gutter-sm px-gutter-sm text-label-sm uppercase hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          onClick={() => alOrdenar(`${campo}-${activa && direccion === 'asc' ? 'desc' : 'asc'}`)}
        >
          {etiqueta}
          {activa ? (
            <Icono nombre="arrowRight" className={`size-4 ${direccion === 'asc' ? '-rotate-90' : 'rotate-90'}`} />
          ) : null}
        </button>
      </th>
    )
  }
  return (
    <div
      role="region"
      aria-label="Tabla de piezas, desplazamiento horizontal"
      tabIndex={0}
      className="relative overflow-x-auto border-y border-outline-variant focus-visible:outline-2 focus-visible:outline-primary"
    >
      <table aria-label="Piezas del catálogo" className="tabla-catalogo w-full min-w-2xl border-collapse text-body-sm">
        <thead className="border-b-2 border-outline bg-surface-container-low text-on-surface">
          <tr>
            {cabecera('name', 'Pieza')}
            <th scope="col" className="px-gutter-sm text-left text-label-sm uppercase">Especificaciones</th>
            {cabecera('price', 'Precio · USD')}
            <th scope="col" className="px-gutter-sm"><span className="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          {piezas.map((pieza) => (
            <tr
              key={pieza.id}
              data-activa={filtros.pieza === pieza.id}
              className="fila-catalogo border-b border-outline-variant text-on-surface last:border-b-0"
              onPointerEnter={(evento) => {
                // El scroll al enfocar no debe sustituir la vista elegida con teclado.
                if (evento.pointerType === 'mouse' && !evento.currentTarget.parentElement?.contains(document.activeElement)) {
                  alPrevisualizar(pieza.id)
                }
              }}
              onFocus={() => alPrevisualizar(pieza.id)}
            >
              <th scope="row" className="px-gutter-sm py-gutter-md text-left font-normal">
                <span className="block text-title-md">{pieza.name}</span>
                <span className="text-label-xs text-on-surface-variant uppercase">{pieza.brand}</span>
                {pieza.completeness ? (
                  <span className="mt-gutter-xs flex items-center text-on-surface-variant">
                    <IndicadorCompletitud completeness={pieza.completeness} />
                  </span>
                ) : null}
                {compatibles ? (
                  <span className="mt-gutter-xs flex items-center gap-gutter-xs text-label-sm">
                    <Icono nombre={veredictos.get(pieza.id) === 'compatible' ? 'check' : 'info'} className="size-4" />
                    {etiquetaVeredicto(veredictos.get(pieza.id) ?? 'sin_datos')}
                  </span>
                ) : null}
              </th>
              <td className="px-gutter-sm py-gutter-md">
                {pieza.key_specs.length > 0 ? (
                  <EspecificacionesClave specs={pieza.key_specs} />
                ) : <span className="text-on-surface-variant">Sin especificaciones clave</span>}
              </td>
              <td className="whitespace-nowrap px-gutter-sm py-gutter-md text-right font-mono text-mono-md tabular-nums">
                {formatearPrecio(pieza.reference_price)}
              </td>
              <td className="px-gutter-sm py-gutter-md text-right">
                <button
                  type="button"
                  aria-label={`Ver ficha de ${pieza.name}`}
                  onClick={() => alAbrir(pieza.id)}
                  className="inline-flex min-h-11 items-center gap-gutter-xs whitespace-nowrap border border-current px-gutter-sm text-label-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                >
                  Ver ficha<Icono nombre="arrowRight" className="size-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
