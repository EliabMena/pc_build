import { createFileRoute } from '@tanstack/react-router'
import { useDashboard } from '../api/queries'
import { Consulta, EstadoVacio } from '../components/data-state'
import { GraficasDashboard } from '../components/dashboard-charts'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import { nombreCategoria } from '../lib/categories'
import { etiquetaErrorCompatibilidad, type DashboardReport } from '../lib/dashboard'
import { formatearEntero } from '../lib/format'

export const Route = createFileRoute('/dashboard')({
  component: Dashboard,
})

function Dashboard() {
  const consulta = useDashboard()

  return (
    <div>
      <PageHeader
        compacta
        eyebrow="Dashboard"
        titulo="Uso agregado y anónimo"
        descripcion="Piezas más elegidas, errores de compatibilidad frecuentes y cobertura de los FPS. Cifras agregadas por la API; sin datos personales."
      />

      <Consulta consulta={consulta} mensajeCarga="Cargando dashboard…">
        {(informe) => <ContenidoDashboard informe={informe} />}
      </Consulta>
    </div>
  )
}

/** Panel del dashboard con sus vacíos independientes por métrica. */
export function ContenidoDashboard({ informe }: { informe: DashboardReport }) {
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
    <div className="grid gap-gutter-lg lg:grid-cols-4 lg:items-start">
      <aside
        aria-labelledby="resumen-dashboard"
        className="border-t-2 border-outline bg-surface-container-lowest p-gutter-md lg:sticky lg:top-16 lg:col-span-1"
      >
        <div className="flex items-baseline justify-between gap-gutter-sm">
          <h2
            id="resumen-dashboard"
            className="text-label-lg tracking-widest text-on-surface uppercase"
          >
            Resumen
          </h2>
          <span className="font-mono text-label-sm text-on-surface-variant">API</span>
        </div>
        <dl className="mt-gutter-sm flex flex-col">
          <FilaResumen
            etiqueta="Consultas de FPS"
            valor={formatearEntero(informe.data_coverage.total)}
          />
          <FilaResumen
            etiqueta="Directas"
            valor={formatearEntero(informe.data_coverage.direct)}
          />
          <FilaResumen
            etiqueta="Estimadas"
            valor={formatearEntero(informe.data_coverage.estimated)}
          />
          <FilaResumen
            etiqueta="Extrapoladas"
            valor={formatearEntero(informe.data_coverage.extrapolated)}
          />
          <FilaResumen
            etiqueta="Sin datos"
            valor={formatearEntero(informe.data_coverage.insufficient)}
          />
        </dl>
        <p className="mt-gutter-md text-label-xs text-on-surface-variant">
          Agregado anónimo publicado por la API. Sin datos personales.
        </p>
      </aside>

      <div className="flex min-w-0 flex-col gap-gutter-lg lg:col-span-3">
        <GraficasDashboard informe={informe} />

        <section
          aria-labelledby="errores"
          className="border-t-2 border-outline bg-surface-container-lowest p-gutter-md"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
            <h2 id="errores" className="text-label-lg tracking-widest text-on-surface uppercase">
              Errores de compatibilidad
            </h2>
            <span className="text-label-xs text-on-surface-variant">
              Reglas con gravedad de error
            </span>
          </div>
          {informe.compatibility_errors.length === 0 ? (
            <p className="mt-gutter-sm bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
              No se registraron errores de compatibilidad.
            </p>
          ) : (
            <ul className="mt-gutter-sm flex flex-col">
              {informe.compatibility_errors.map((error) => (
                <li
                  key={error.code}
                  className="flex items-start justify-between gap-gutter-sm border-b border-outline-variant py-gutter-sm text-body-sm last:border-b-0"
                >
                  <span className="flex items-start gap-gutter-xs text-on-surface">
                    <Icono nombre="error" className="mt-gutter-xs size-4 shrink-0 text-error" />
                    {etiquetaErrorCompatibilidad(error.code)}
                  </span>
                  <span className="shrink-0 font-mono text-mono-sm text-on-surface tabular-nums">
                    {formatearEntero(error.occurrences)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid gap-gutter-lg md:grid-cols-2">
          <section
            aria-labelledby="mas-elegidas"
            className="border-t-2 border-outline bg-surface-container-lowest p-gutter-md"
          >
            <h2
              id="mas-elegidas"
              className="text-label-lg tracking-widest text-on-surface uppercase"
            >
              Piezas más elegidas
            </h2>
            {informe.most_selected_components.length === 0 ? (
              <p className="mt-gutter-sm bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
                Sin configuraciones guardadas todavía.
              </p>
            ) : (
              <ul className="mt-gutter-sm flex flex-col">
                {informe.most_selected_components.map((pieza) => (
                  <li
                    key={`${pieza.category}-${pieza.component_id}`}
                    className="flex items-start justify-between gap-gutter-sm border-b border-outline-variant py-gutter-sm text-body-sm last:border-b-0"
                  >
                    <span className="text-on-surface">
                      {pieza.name ?? `Pieza ${pieza.component_id}`}
                      <span className="block text-label-xs text-on-surface-variant uppercase">
                        {nombreCategoria(pieza.category)}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-mono-sm text-on-surface tabular-nums">
                      {formatearEntero(pieza.selections)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            aria-labelledby="juegos"
            className="border-t-2 border-outline bg-surface-container-lowest p-gutter-md"
          >
            <h2 id="juegos" className="text-label-lg tracking-widest text-on-surface uppercase">
              Juegos más consultados
            </h2>
            {informe.most_queried_games.length === 0 ? (
              <p className="mt-gutter-sm bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
                Sin consultas de FPS todavía.
              </p>
            ) : (
              <ul className="mt-gutter-sm flex flex-col">
                {informe.most_queried_games.map((juego) => (
                  <li
                    key={juego.game}
                    className="flex items-start justify-between gap-gutter-sm border-b border-outline-variant py-gutter-sm text-body-sm last:border-b-0"
                  >
                    <span className="text-on-surface">{juego.game}</span>
                    <span className="shrink-0 font-mono text-mono-sm text-on-surface tabular-nums">
                      {formatearEntero(juego.queries)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {informe.notes.length > 0 ? (
          <section aria-labelledby="notas" className="border-t border-outline-variant pt-gutter-sm">
            <h2 id="notas" className="text-label-sm tracking-widest text-on-surface uppercase">
              Notas
            </h2>
            <ul className="mt-gutter-xs flex list-disc flex-col gap-gutter-xs pl-gutter-lg text-body-sm text-on-surface-variant">
              {informe.notes.map((nota) => (
                <li key={nota}>{nota}</li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  )
}

function FilaResumen({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between gap-gutter-sm border-b border-outline-variant py-gutter-sm last:border-b-0">
      <dt className="text-label-sm tracking-wide text-on-surface-variant uppercase">{etiqueta}</dt>
      <dd className="shrink-0 font-mono text-mono-md text-on-surface tabular-nums">{valor}</dd>
    </div>
  )
}
