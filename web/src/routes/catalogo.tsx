import { createFileRoute } from '@tanstack/react-router'
import { useCatalogo } from '../api/queries'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseInsignia,
  claseTarjeta,
} from '../components/ui'
import {
  CATEGORIAS,
  parsearBusqueda,
  parsearCategoria,
  parsearPagina,
  type Categoria,
} from '../lib/categories'
import { formatearEntero, formatearPrecio } from '../lib/format'

interface BusquedaCatalogo {
  categoria?: Categoria
  q?: string
  pagina?: number
}

const TAMANO_PAGINA = 12

export const Route = createFileRoute('/catalogo')({
  validateSearch: (search: Record<string, unknown>): BusquedaCatalogo => ({
    categoria: search['categoria'] === undefined ? undefined : parsearCategoria(search['categoria']),
    q: parsearBusqueda(search['q']),
    pagina: search['pagina'] === undefined ? undefined : parsearPagina(search['pagina']),
  }),
  component: Catalogo,
})

function Catalogo() {
  const busqueda = Route.useSearch()
  const navegar = Route.useNavigate()

  const categoria = busqueda.categoria ?? 'cpu'
  const texto = busqueda.q
  const pagina = busqueda.pagina ?? 1

  const consulta = useCatalogo({
    category: categoria,
    q: texto,
    page: pagina,
    page_size: TAMANO_PAGINA,
  })

  const nombreCategoriaActual =
    CATEGORIAS.find((item) => item.id === categoria)?.nombre ?? categoria

  return (
    <div>
      <PageHeader
        eyebrow="Catálogo"
        titulo="Piezas para tu configuración"
        descripcion="Explora por categoría y consulta el precio de referencia. Los datos vienen del dataset y los precios no son en vivo."
      />

      <div className="flex flex-col gap-gutter-md">
        <nav aria-label="Categorías" className="overflow-x-auto">
          <ul className="flex items-center gap-gutter-xs">
            {CATEGORIAS.map((item) => {
              const activa = item.id === categoria
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={activa ? 'page' : undefined}
                    onClick={() =>
                      void navegar({
                        search: (anterior) => ({
                          ...anterior,
                          categoria: item.id,
                          pagina: undefined,
                        }),
                      })
                    }
                    className={`inline-flex min-h-11 items-center gap-gutter-xs rounded-full px-gutter-md text-label-lg transition-colors duration-150 ${
                      activa
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                    }`}
                  >
                    <Icono nombre={item.icono} className="size-4" />
                    {item.nombre}
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>

        <form
          key={texto ?? ''}
          className="flex flex-col gap-gutter-sm sm:flex-row"
          onSubmit={(evento) => {
            evento.preventDefault()
            const datos = new FormData(evento.currentTarget)
            const valor = String(datos.get('q') ?? '').trim()
            void navegar({
              search: (anterior) => ({
                ...anterior,
                q: valor === '' ? undefined : valor,
                pagina: undefined,
              }),
            })
          }}
        >
          <label htmlFor="buscar-pieza" className="sr-only">
            Buscar en {nombreCategoriaActual}
          </label>
          <div className="relative flex-1">
            <Icono
              nombre="search"
              className="pointer-events-none absolute top-1/2 left-gutter-md size-5 -translate-y-1/2 text-on-surface-variant"
            />
            <input
              id="buscar-pieza"
              name="q"
              type="search"
              defaultValue={texto ?? ''}
              placeholder={`Buscar en ${nombreCategoriaActual.toLowerCase()}`}
              className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest pr-gutter-md pl-gutter-xl text-body-md text-on-surface placeholder:text-on-surface-variant"
            />
          </div>
          <div className="flex gap-gutter-sm">
            <button type="submit" className={claseBotonPrimario}>
              Buscar
            </button>
            {texto !== undefined ? (
              <button
                type="button"
                className={claseBotonSecundario}
                onClick={() =>
                  void navegar({
                    search: (anterior) => ({ ...anterior, q: undefined, pagina: undefined }),
                  })
                }
              >
                Limpiar
              </button>
            ) : null}
          </div>
        </form>

        <Consulta consulta={consulta} mensajeCarga="Cargando catálogo…">
          {(resultado) => {
            const totalPaginas = Math.max(
              1,
              Math.ceil(resultado.total / Math.max(1, resultado.page_size)),
            )

            if (resultado.items.length === 0) {
              return (
                <EstadoVacio
                  titulo="No encontramos piezas"
                  detalle={
                    texto === undefined
                      ? 'Esta categoría todavía no tiene piezas cargadas.'
                      : `No hay resultados para “${texto}” en ${nombreCategoriaActual.toLowerCase()}.`
                  }
                  accion={
                    texto === undefined ? undefined : (
                      <button
                        type="button"
                        className={claseBotonSecundario}
                        onClick={() =>
                          void navegar({
                            search: (anterior) => ({
                              ...anterior,
                              q: undefined,
                              pagina: undefined,
                            }),
                          })
                        }
                      >
                        Quitar búsqueda
                      </button>
                    )
                  }
                />
              )
            }

            return (
              <div className="flex flex-col gap-gutter-md">
                <ul className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-3">
                  {resultado.items.map((pieza) => (
                    <li key={pieza.id} className={`${claseTarjeta} flex flex-col gap-gutter-xs`}>
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                          {pieza.brand}
                        </p>
                        <span
                          className={`${claseInsignia} bg-surface-container text-on-surface-variant`}
                        >
                          {nombreCategoriaActual}
                        </span>
                      </div>
                      <p className="text-title-md text-on-surface">{pieza.name}</p>
                      <p className="mt-auto pt-gutter-sm text-body-md text-on-surface tabular-nums">
                        {formatearPrecio(pieza.reference_price)}
                      </p>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-xl border border-outline-variant p-gutter-sm">
                  <p className="text-body-sm text-on-surface-variant" aria-live="polite">
                    Página {formatearEntero(resultado.page)} de {formatearEntero(totalPaginas)} ·{' '}
                    {formatearEntero(resultado.total)} piezas
                  </p>
                  <div className="flex gap-gutter-sm">
                    <button
                      type="button"
                      disabled={resultado.page <= 1}
                      className={claseBotonSecundario}
                      onClick={() =>
                        void navegar({
                          search: (anterior) => ({
                            ...anterior,
                            pagina: Math.max(1, resultado.page - 1),
                          }),
                        })
                      }
                    >
                      <Icono nombre="chevronLeft" className="size-4" />
                      Anterior
                    </button>
                    <button
                      type="button"
                      disabled={resultado.page >= totalPaginas}
                      className={claseBotonSecundario}
                      onClick={() =>
                        void navegar({
                          search: (anterior) => ({
                            ...anterior,
                            pagina: resultado.page + 1,
                          }),
                        })
                      }
                    >
                      Siguiente
                      <Icono nombre="chevronRight" className="size-4" />
                    </button>
                  </div>
                </div>
              </div>
            )
          }}
        </Consulta>
      </div>
    </div>
  )
}
