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
    <div className="grid border border-outline-variant bg-surface-container-lowest text-on-surface lg:grid-cols-[15rem_minmax(0,1fr)]">
      <section
        aria-labelledby="resumen-dashboard"
        className="border-b border-outline-variant p-gutter-md lg:row-span-4 lg:border-r lg:border-b-0"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
          <h2 id="resumen-dashboard" className="text-title-md text-on-surface">
            Resumen
          </h2>
          <span className="font-mono text-label-sm text-on-surface-variant">API</span>
        </div>
        <dl className="mt-gutter-md grid grid-cols-2 gap-x-gutter-md sm:grid-cols-3 lg:grid-cols-1">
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
      </section>

      <section
        aria-labelledby="errores"
        className="min-w-0 border-b border-outline-variant p-gutter-md"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
          <h2 id="errores" className="text-title-md text-on-surface">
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

      <GraficasDashboard informe={informe} />

      <div className="grid min-w-0 divide-y divide-outline-variant xl:grid-cols-2 xl:divide-x xl:divide-y-0">
        <section
          aria-labelledby="mas-elegidas"
          className="min-w-0 p-gutter-md"
        >
          <h2 id="mas-elegidas" className="text-title-md text-on-surface">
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
          className="min-w-0 p-gutter-md"
        >
          <h2 id="juegos" className="text-title-md text-on-surface">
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
        <section aria-labelledby="notas" className="min-w-0 border-t border-outline-variant p-gutter-md">
          <h2 id="notas" className="text-label-sm text-on-surface-variant uppercase">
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
  )
}

function FilaResumen({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-col gap-gutter-xs border-t border-outline-variant py-gutter-md">
      <dt className="text-label-sm tracking-wide text-on-surface-variant uppercase">{etiqueta}</dt>
      <dd className="font-mono text-mono-md text-on-surface tabular-nums">{valor}</dd>
    </div>
  )
}
