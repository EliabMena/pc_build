import { Link, createFileRoute } from '@tanstack/react-router'
import { useCatalogo } from '../api/queries'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import { claseBotonPrimario, claseInsignia, claseTarjeta } from '../components/ui'
import { CATEGORIAS } from '../lib/categories'
import { formatearPrecio } from '../lib/format'

export const Route = createFileRoute('/armador')({
  component: Armador,
})

function Armador() {
  const sugerencias = useCatalogo({ category: 'cpu', page: 1, page_size: 3 })

  return (
    <div>
      <PageHeader
        eyebrow="Armador"
        titulo="Arma tu configuración"
        descripcion="Revisa los espacios de cada categoría y elige piezas del catálogo. La configuración en curso se guardará y podrá compartirse con un enlace."
        acciones={
          <Link to="/catalogo" search={{ categoria: 'cpu' }} className={claseBotonPrimario}>
            Elegir primera pieza
          </Link>
        }
      />

      <section aria-labelledby="espacios" className="mb-section">
        <h2 id="espacios" className="mb-gutter-md text-headline-md text-on-surface">
          Espacios de la configuración
        </h2>
        <ul className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORIAS.map((categoria) => (
            <li key={categoria.id} className={`${claseTarjeta} flex flex-col gap-gutter-sm`}>
              <div className="flex items-start justify-between gap-gutter-sm">
                <Icono nombre={categoria.icono} className="size-6 text-on-surface" />
                <span className={`${claseInsignia} bg-surface-container text-on-surface-variant`}>
                  Sin elegir
                </span>
              </div>
              <div>
                <p className="text-label-lg text-on-surface">{categoria.nombre}</p>
                <p className="text-body-sm text-on-surface-variant">{categoria.descripcion}</p>
              </div>
              <Link
                to="/catalogo"
                search={{ categoria: categoria.id }}
                className="mt-auto inline-flex min-h-11 items-center gap-gutter-xs rounded-full border border-outline-variant px-gutter-md text-label-lg text-on-surface transition-colors duration-150 hover:bg-surface-container"
              >
                Elegir
                <Icono nombre="chevronRight" className="size-4" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sugerencias">
        <h2 id="sugerencias" className="text-headline-md text-on-surface">
          Procesadores para empezar
        </h2>
        <p className="mt-gutter-xs mb-gutter-md text-body-sm text-on-surface-variant">
          Una muestra del catálogo de CPU. Puedes cambiarla desde el catálogo completo.
        </p>

        <Consulta consulta={sugerencias} mensajeCarga="Cargando procesadores…">
          {(pagina) =>
            pagina.items.length === 0 ? (
              <EstadoVacio
                titulo="Todavía no hay procesadores cargados"
                detalle="El catálogo está vacío. Vuelve cuando se haya cargado el dataset."
              />
            ) : (
              <ul className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-3">
                {pagina.items.map((pieza) => (
                  <li key={pieza.id} className={`${claseTarjeta} flex flex-col gap-gutter-xs`}>
                    <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                      {pieza.brand}
                    </p>
                    <p className="text-title-md text-on-surface">{pieza.name}</p>
                    <p className="mt-auto pt-gutter-sm text-body-md text-on-surface tabular-nums">
                      {formatearPrecio(pieza.reference_price)}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Consulta>
      </section>
    </div>
  )
}
