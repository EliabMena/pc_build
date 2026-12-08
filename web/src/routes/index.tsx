import { Link, createFileRoute } from '@tanstack/react-router'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { claseBotonPrimario, claseBotonSecundario, claseTarjeta } from '../components/ui'
import { useCatalogo, useSalud } from '../api/queries'
import { formatearPrecio } from '../lib/format'
import { CATEGORIAS } from '../lib/categories'

export const Route = createFileRoute('/')({
  component: Inicio,
})

function Inicio() {
  const salud = useSalud()
  const destacados = useCatalogo({ category: 'gpu', page: 1, page_size: 3 })

  return (
    <div className="flex flex-col gap-section">
      <section className="grid items-start gap-gutter-xl lg:grid-cols-2">
        <div className="flex flex-col gap-gutter-md">
          <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
            Armado sin cuenta
          </p>
          <h1 className="text-display-lg-mobile text-on-surface md:text-display-lg">
            Tu PC, pieza por pieza.
          </h1>
          <p className="max-w-xl text-body-md text-on-surface-variant">
            Explora el catálogo, arma una configuración y compártela con un enlace. La
            compatibilidad, el consumo y los FPS los calcula la API: aquí solo ves el resultado.
          </p>
          <div className="flex flex-wrap gap-gutter-sm">
            <Link to="/armador" className={claseBotonPrimario}>
              Empezar a armar
              <Icono nombre="arrowRight" className="size-4" />
            </Link>
            <Link
              to="/catalogo"
              search={{ categoria: 'cpu' }}
              className={claseBotonSecundario}
            >
              Explorar catálogo
            </Link>
          </div>
        </div>

        <div className="flex flex-col gap-gutter-md">
          <div className={claseTarjeta}>
            <h2 className="text-title-md text-on-surface">Estado del servicio</h2>
            <div className="mt-gutter-sm">
              <Consulta consulta={salud} mensajeCarga="Comprobando la API…">
                {(estado) =>
                  estado.status === 'ok' && estado.database === 'ok' ? (
                    <p className="flex items-center gap-gutter-sm text-body-sm text-success">
                      <Icono nombre="check" className="size-5 shrink-0" />
                      API y base de datos operativas.
                    </p>
                  ) : (
                    <p className="flex items-center gap-gutter-sm text-body-sm text-warning">
                      <Icono nombre="info" className="size-5 shrink-0" />
                      La API responde, pero la base de datos no está disponible.
                    </p>
                  )
                }
              </Consulta>
            </div>
          </div>

          <div className={claseTarjeta}>
            <h2 className="text-title-md text-on-surface">En tres pasos</h2>
            <ol className="mt-gutter-sm flex flex-col gap-gutter-sm text-body-sm text-on-surface-variant">
              <li className="flex gap-gutter-sm">
                <span className="text-label-lg text-on-surface">1.</span>
                Elige las piezas que necesitas.
              </li>
              <li className="flex gap-gutter-sm">
                <span className="text-label-lg text-on-surface">2.</span>
                Revisa compatibilidad y consumo antes de guardar.
              </li>
              <li className="flex gap-gutter-sm">
                <span className="text-label-lg text-on-surface">3.</span>
                Guarda y comparte la configuración.
              </li>
            </ol>
          </div>
        </div>
      </section>

      <section aria-labelledby="destacados">
        <div className="mb-gutter-md flex flex-wrap items-end justify-between gap-gutter-sm">
          <div>
            <h2 id="destacados" className="text-headline-md text-on-surface">
              Tarjetas gráficas destacadas
            </h2>
            <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
              Una muestra del catálogo disponible.
            </p>
          </div>
          <Link
            to="/catalogo"
            search={{ categoria: 'gpu' }}
            className="inline-flex min-h-11 items-center gap-gutter-xs rounded-full px-gutter-md text-label-lg text-on-surface hover:bg-surface-container"
          >
            Ver todas
            <Icono nombre="chevronRight" className="size-4" />
          </Link>
        </div>

        <Consulta consulta={destacados} mensajeCarga="Cargando piezas…">
          {(pagina) =>
            pagina.items.length === 0 ? (
              <EstadoVacio
                titulo="Todavía no hay piezas cargadas"
                detalle="El catálogo está vacío. Vuelve cuando se haya cargado el dataset."
              />
            ) : (
              <ul className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-3">
                {pagina.items.map((pieza) => (
                  <li key={pieza.id} className={claseTarjeta}>
                    <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                      {pieza.brand}
                    </p>
                    <p className="mt-gutter-xs text-title-md text-on-surface">{pieza.name}</p>
                    <p className="mt-gutter-sm text-body-md text-on-surface tabular-nums">
                      {formatearPrecio(pieza.reference_price)}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Consulta>
      </section>

      <section aria-labelledby="comparte" className="rounded-hero bg-brand-purple p-gutter-xl text-white sm:p-section">
        <div className="flex max-w-2xl flex-col gap-gutter-md">
          <h2 id="comparte" className="text-headline-lg-mobile md:text-headline-lg">
            Comparte tu configuración con un enlace.
          </h2>
          <p className="text-body-md text-white">
            Sin cuenta y sin datos personales. Quien abra el enlace verá las piezas, el precio y
            el consumo estimado.
          </p>
          <Link
            to="/armador"
            className="inline-flex min-h-11 w-fit items-center gap-gutter-sm rounded-full bg-white px-gutter-lg py-gutter-sm text-label-lg text-brand-purple transition-colors duration-150 hover:opacity-90"
          >
            Crear mi configuración
            <Icono nombre="arrowRight" className="size-4" />
          </Link>
        </div>
      </section>

      <section aria-labelledby="categorias">
        <h2 id="categorias" className="text-headline-md text-on-surface">
          Explora por categoría
        </h2>
        <ul className="mt-gutter-md grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORIAS.map((categoria) => (
            <li key={categoria.id}>
              <Link
                to="/catalogo"
                search={{ categoria: categoria.id }}
                className="flex min-h-11 flex-col gap-gutter-sm rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md transition-colors duration-150 hover:bg-surface-container"
              >
                <Icono nombre={categoria.icono} className="size-6 text-on-surface" />
                <span className="text-label-lg text-on-surface">{categoria.nombre}</span>
                <span className="text-body-sm text-on-surface-variant">
                  {categoria.descripcion}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
