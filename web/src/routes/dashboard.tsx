import { createFileRoute } from '@tanstack/react-router'
import { useDashboard } from '../api/queries'
import { Consulta, EstadoVacio } from '../components/data-state'
import { PageHeader } from '../components/page-header'
import { claseTarjeta } from '../components/ui'
import { nombreCategoria } from '../lib/categories'
import { formatearEntero } from '../lib/format'

export const Route = createFileRoute('/dashboard')({
  component: Dashboard,
})

function Dashboard() {
  const consulta = useDashboard()

  return (
    <div>
      <PageHeader
        eyebrow="Dashboard"
        titulo="Uso agregado y anónimo"
        descripcion="Resumen de las piezas más elegidas, errores de compatibilidad frecuentes y cobertura de los FPS. No incluye datos personales."
      />

      <Consulta consulta={consulta} mensajeCarga="Cargando dashboard…">
        {(informe) => {
          const sinDatos =
            informe.data_coverage.total === 0 &&
            informe.most_selected_components.length === 0 &&
            informe.compatibility_errors.length === 0 &&
            informe.most_queried_games.length === 0 &&
            informe.budget_ranges.every((banda) => banda.configurations === 0)

          if (sinDatos) {
            return (
              <EstadoVacio
                titulo="Todavía no hay datos de uso"
                detalle="Cuando se guarden configuraciones y se consulten FPS, el panel mostrará el agregado aquí."
              />
            )
          }

          return (
            <div className="flex flex-col gap-gutter-lg">
              <div className="grid gap-gutter-md md:grid-cols-2">
                <section className={claseTarjeta} aria-labelledby="mas-elegidas">
                  <h2 id="mas-elegidas" className="text-title-md text-on-surface">
                    Piezas más elegidas
                  </h2>
                  {informe.most_selected_components.length === 0 ? (
                    <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
                      Sin configuraciones guardadas todavía.
                    </p>
                  ) : (
                    <ul className="mt-gutter-sm flex flex-col gap-gutter-sm">
                      {informe.most_selected_components.map((pieza) => (
                        <li
                          key={`${pieza.category}-${pieza.component_id}`}
                          className="flex items-start justify-between gap-gutter-sm text-body-sm"
                        >
                          <span className="text-on-surface">
                            {pieza.name ?? `Pieza ${pieza.component_id}`}
                            <span className="block text-on-surface-variant">
                              {nombreCategoria(pieza.category)}
                            </span>
                          </span>
                          <span className="shrink-0 text-on-surface tabular-nums">
                            {formatearEntero(pieza.selections)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={claseTarjeta} aria-labelledby="errores">
                  <h2 id="errores" className="text-title-md text-on-surface">
                    Errores de compatibilidad
                  </h2>
                  {informe.compatibility_errors.length === 0 ? (
                    <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
                      No se registraron errores de compatibilidad.
                    </p>
                  ) : (
                    <ul className="mt-gutter-sm flex flex-col gap-gutter-sm">
                      {informe.compatibility_errors.map((error) => (
                        <li
                          key={error.code}
                          className="flex items-start justify-between gap-gutter-sm text-body-sm"
                        >
                          <span className="text-on-surface">
                            Regla {error.rule}
                            <span className="block text-on-surface-variant">{error.code}</span>
                          </span>
                          <span className="shrink-0 text-on-surface tabular-nums">
                            {formatearEntero(error.occurrences)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={claseTarjeta} aria-labelledby="juegos">
                  <h2 id="juegos" className="text-title-md text-on-surface">
                    Juegos más consultados
                  </h2>
                  {informe.most_queried_games.length === 0 ? (
                    <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
                      Sin consultas de FPS todavía.
                    </p>
                  ) : (
                    <ul className="mt-gutter-sm flex flex-col gap-gutter-sm">
                      {informe.most_queried_games.map((juego) => (
                        <li
                          key={juego.game}
                          className="flex items-start justify-between gap-gutter-sm text-body-sm"
                        >
                          <span className="text-on-surface">{juego.game}</span>
                          <span className="shrink-0 text-on-surface tabular-nums">
                            {formatearEntero(juego.queries)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={claseTarjeta} aria-labelledby="presupuestos">
                  <h2 id="presupuestos" className="text-title-md text-on-surface">
                    Presupuestos observados
                  </h2>
                  <ul className="mt-gutter-sm flex flex-col gap-gutter-sm">
                    {informe.budget_ranges.map((banda) => (
                      <li
                        key={banda.label}
                        className="flex items-start justify-between gap-gutter-sm text-body-sm"
                      >
                        <span className="text-on-surface">{banda.label}</span>
                        <span className="shrink-0 text-on-surface tabular-nums">
                          {formatearEntero(banda.configurations)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <section className={claseTarjeta} aria-labelledby="cobertura">
                <h2 id="cobertura" className="text-title-md text-on-surface">
                  Cobertura de los FPS
                </h2>
                <dl className="mt-gutter-sm grid grid-cols-2 gap-gutter-md sm:grid-cols-5">
                  <Cobertura etiqueta="Directos" valor={informe.data_coverage.direct} />
                  <Cobertura etiqueta="Estimados" valor={informe.data_coverage.estimated} />
                  <Cobertura
                    etiqueta="Extrapolados"
                    valor={informe.data_coverage.extrapolated}
                  />
                  <Cobertura
                    etiqueta="Sin datos"
                    valor={informe.data_coverage.insufficient}
                  />
                  <Cobertura etiqueta="Total" valor={informe.data_coverage.total} />
                </dl>
              </section>

              {informe.notes.length > 0 ? (
                <section aria-labelledby="notas" className="text-body-sm text-on-surface-variant">
                  <h2 id="notas" className="mb-gutter-xs text-label-lg text-on-surface">
                    Notas
                  </h2>
                  <ul className="flex list-disc flex-col gap-gutter-xs pl-gutter-lg">
                    {informe.notes.map((nota) => (
                      <li key={nota}>{nota}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          )
        }}
      </Consulta>
    </div>
  )
}

function Cobertura({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <div>
      <dt className="text-label-sm text-on-surface-variant">{etiqueta}</dt>
      <dd className="text-title-md text-on-surface tabular-nums">{formatearEntero(valor)}</dd>
    </div>
  )
}
