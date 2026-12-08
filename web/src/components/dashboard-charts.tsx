/**
 * Gráficas del dashboard agregado (spec 3.7).
 *
 * Recharts solo dibuja los agregados que publica la API. Cada gráfica lleva
 * su leyenda con etiqueta y valor visibles: el color nunca es el único canal.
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
import { claseTarjeta } from './ui'

const COLORES_COBERTURA = [
  'var(--primary)',
  'var(--secondary)',
  'var(--tertiary)',
  'var(--surface-container-highest)',
] as const

const ESTILO_EJE = {
  fill: 'var(--on-surface-variant)',
  fontSize: 12,
} as const

/** Presupuestos observados y cobertura de los FPS. */
export function GraficasDashboard({ informe }: { informe: DashboardReport }) {
  const presupuesto = datosPresupuesto(informe)
  const cobertura = datosCobertura(informe)
  const hayPresupuesto = presupuesto.some((punto) => punto.valor > 0)
  const hayCobertura = cobertura.some((punto) => punto.valor > 0)

  if (!hayPresupuesto && !hayCobertura) {
    return (
      <div className="rounded-xl border border-dashed border-outline bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant">
        Todavía no hay datos para graficar. Guarda configuraciones y consulta FPS para llenar el
        dashboard.
      </div>
    )
  }

  return (
    <div className="grid gap-gutter-md md:grid-cols-2">
      <section className={claseTarjeta} aria-labelledby="grafica-presupuestos">
        <h2 id="grafica-presupuestos" className="text-title-md text-on-surface">
          Presupuestos observados
        </h2>
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          Configuraciones guardadas por rango de precio de referencia en USD.
        </p>
        {hayPresupuesto ? (
          <div className="mt-gutter-sm w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" aspect={1.8}>
              <BarChart data={presupuesto} layout="vertical" margin={{ left: 8, right: 28 }}>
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
                  width={152}
                  tick={ESTILO_EJE}
                  stroke="var(--outline-variant)"
                />
                <Tooltip cursor={{ fill: 'var(--surface-container)' }} />
                <Bar dataKey="valor" name="Configuraciones" fill="var(--primary)" radius={6}>
                  <LabelList
                    dataKey="valor"
                    position="right"
                    fill="var(--on-surface)"
                    fontSize={12}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
            Todavía no hay configuraciones guardadas en ninguna banda.
          </p>
        )}
        <ListaValores puntos={presupuesto} sufijo="configuraciones" />
      </section>

      <section className={claseTarjeta} aria-labelledby="grafica-cobertura">
        <h2 id="grafica-cobertura" className="text-title-md text-on-surface">
          Cobertura de los FPS
        </h2>
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          Consultas del simulador según el origen del dato. Los FPS son estimados.
        </p>
        {hayCobertura ? (
          <div className="mt-gutter-sm w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" aspect={1.8}>
              <BarChart data={cobertura} margin={{ left: 8, right: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--outline-variant)" />
                <XAxis
                  dataKey="nombre"
                  tick={ESTILO_EJE}
                  stroke="var(--outline-variant)"
                  interval={0}
                />
                <YAxis
                  allowDecimals={false}
                  tick={ESTILO_EJE}
                  stroke="var(--outline-variant)"
                />
                <Tooltip cursor={{ fill: 'var(--surface-container)' }} />
                <Bar dataKey="valor" name="Consultas" radius={6}>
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
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
            Todavía no hay consultas de FPS para clasificar por origen.
          </p>
        )}
        <ListaValores puntos={cobertura} sufijo="consultas" />
      </section>
    </div>
  )
}

function ListaValores({ puntos, sufijo }: { puntos: PuntoGrafica[]; sufijo: string }) {
  return (
    <ul className="mt-gutter-sm flex flex-col gap-gutter-xs">
      {puntos.map((punto) => (
        <li
          key={punto.nombre}
          className="flex items-baseline justify-between gap-gutter-sm text-body-sm"
        >
          <span className="text-on-surface-variant">{punto.nombre}</span>
          <span className="shrink-0 text-on-surface tabular-nums">
            {formatearEntero(punto.valor)} {sufijo}
          </span>
        </li>
      ))}
    </ul>
  )
}
