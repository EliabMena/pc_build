/**
 * Gráficas del dashboard agregado (spec 3.7).
 *
 * Recharts solo dibuja los agregados que publica la API. Cada gráfica tiene su
 * propio vacío: una métrica sin datos no oculta la otra. La cifra visible y la
 * lista de valores acompañan al color; la gráfica es decorativa para lectores
 * de pantalla.
 */
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatearEntero } from '../lib/format'
import {
  datosCobertura,
  datosPresupuesto,
  type DashboardReport,
  type PuntoGrafica,
} from '../lib/dashboard'

const COLORES_COBERTURA = [
  'var(--primary)',
  'var(--on-surface-variant)',
  'var(--outline)',
  'var(--outline-variant)',
] as const

const ESTILO_EJE = {
  fill: 'var(--on-surface-variant)',
  fontSize: 12,
  fontFamily: 'var(--font-mono)',
} as const

const ESTILO_EJE_INCLINADO = {
  ...ESTILO_EJE,
  angle: -30,
  textAnchor: 'end',
} as const

/** Presupuestos observados y cobertura de los FPS. */
export function GraficasDashboard({ informe }: { informe: DashboardReport }) {
  const presupuesto = datosPresupuesto(informe)
  const cobertura = datosCobertura(informe)
  const hayPresupuesto = presupuesto.some((punto) => punto.valor > 0)
  const hayCobertura = cobertura.some((punto) => punto.valor > 0)

  return (
    <div className="grid min-w-0 divide-y divide-outline-variant border-b border-outline-variant xl:grid-cols-2 xl:divide-x xl:divide-y-0">
      <section
        className="min-w-0 p-gutter-md"
        aria-labelledby="grafica-presupuestos"
      >
        <h2 id="grafica-presupuestos" className="text-title-md text-on-surface">
          Presupuestos observados
        </h2>
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          Configuraciones guardadas por rango de precio de referencia en USD.
        </p>
        {hayPresupuesto ? (
          <>
            <div className="mt-gutter-sm w-full" aria-hidden="true">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={presupuesto} layout="vertical" margin={{ left: 0, right: 48 }}>
                  <CartesianGrid horizontal={false} stroke="var(--outline-variant)" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={ESTILO_EJE}
                    stroke="var(--outline-variant)"
                  />
                  <YAxis
                    type="category"
                    dataKey="nombre"
                    width={120}
                    tick={ESTILO_EJE}
                    stroke="var(--outline-variant)"
                  />
                  <Tooltip cursor={{ fill: 'var(--surface-container)' }} />
                  <Bar dataKey="valor" name="Configuraciones" fill="var(--primary)" maxBarSize={24}>
                    <LabelList
                      dataKey="valor"
                      position="right"
                      fill="var(--on-surface)"
                      fontSize={12}
                      fontFamily="var(--font-mono)"
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ListaValores puntos={presupuesto} sufijo="configuraciones" />
          </>
        ) : (
          <p className="mt-gutter-sm bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
            Todavía no hay configuraciones guardadas en ninguna banda.
          </p>
        )}
      </section>

      <section
        className="min-w-0 p-gutter-md"
        aria-labelledby="grafica-cobertura"
      >
        <h2 id="grafica-cobertura" className="text-title-md text-on-surface">
          Cobertura de los FPS
        </h2>
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          Consultas del simulador según el origen del dato. Los FPS son estimados.
        </p>
        {hayCobertura ? (
          <>
            <div className="mt-gutter-sm w-full" aria-hidden="true">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={cobertura} margin={{ top: 24, left: 0, right: 16 }}>
                  <CartesianGrid vertical={false} stroke="var(--outline-variant)" />
                  <XAxis
                    dataKey="nombre"
                    height={56}
                    tick={ESTILO_EJE_INCLINADO}
                    stroke="var(--outline-variant)"
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    width={32}
                    tick={ESTILO_EJE}
                    stroke="var(--outline-variant)"
                  />
                  <Tooltip cursor={{ fill: 'var(--surface-container)' }} />
                  <Bar dataKey="valor" name="Consultas" maxBarSize={40}>
                    {cobertura.map((punto, indice) => (
                      <Cell
                        key={punto.nombre}
                        fill={COLORES_COBERTURA[indice] ?? 'var(--primary)'}
                      />
                    ))}
                    <LabelList
                      dataKey="valor"
                      position="top"
                      fill="var(--on-surface)"
                      fontSize={12}
                      fontFamily="var(--font-mono)"
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ListaValores puntos={cobertura} sufijo="consultas" />
          </>
        ) : (
          <p className="mt-gutter-sm bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
            Todavía no hay consultas de FPS para clasificar por origen.
          </p>
        )}
      </section>
    </div>
  )
}

function ListaValores({ puntos, sufijo }: { puntos: PuntoGrafica[]; sufijo: string }) {
  return (
    <ul className="mt-gutter-sm flex flex-col">
      {puntos.map((punto) => (
        <li
          key={punto.nombre}
          className="flex flex-wrap items-baseline justify-between gap-x-gutter-sm border-b border-outline-variant py-gutter-sm text-body-sm last:border-b-0"
        >
          <span className="text-on-surface-variant">{punto.nombre}</span>
          <span className="shrink-0 font-mono text-mono-sm text-on-surface tabular-nums">
            {formatearEntero(punto.valor)} {sufijo}
          </span>
        </li>
      ))}
    </ul>
  )
}
