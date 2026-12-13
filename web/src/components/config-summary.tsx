/** Resumen de precio y consumo de una configuración (spec 3.1). */
import type { components } from '../api/schema'
import { formatearConsumo, formatearPrecio } from '../lib/format'
import { Icono } from './icon'
import { claseTarjeta } from './ui'

type ConfigurationSummary = components['schemas']['ConfigurationSummary']

export function ResumenConfiguracion({
  resumen,
  piezasCount,
  estado,
  columnas = 2,
  reticula = false,
}: {
  resumen: ConfigurationSummary | null
  piezasCount?: number
  estado?: 'cargando' | 'error'
  /** En columnas estrechas (barra lateral) las tarjetas se apilan. */
  columnas?: 1 | 2
  /** Presentación de metadatos en la configuración compartida. */
  reticula?: boolean
}) {
  const vacio = piezasCount === 0
  return (
    <div className={reticula ? 'grid divide-y divide-outline-variant' : columnas === 2 ? 'grid gap-gutter-md sm:grid-cols-2' : 'grid gap-gutter-md'}>
      <div className={reticula ? 'min-w-0 p-gutter-lg' : claseTarjeta}>
        <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
          Precio total
        </p>
        <p className={`mt-gutter-xs text-headline-md text-on-surface tabular-nums ${reticula ? 'break-words font-mono' : ''}`}>
          {resumen === null && !vacio ? '—' : formatearPrecio(resumen?.total_price)}
        </p>
        {vacio ? (
          <p className="mt-gutter-xs text-body-sm text-on-surface-variant">Agrega piezas para ver el resumen.</p>
        ) : resumen === null ? (
          <p
            role={estado === 'error' ? 'alert' : 'status'}
            className="mt-gutter-xs text-body-sm text-on-surface-variant"
          >
            {estado === 'error' ? 'No disponible' : 'Consultando…'}
          </p>
        ) : resumen.price_complete ? (
          <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
            Todas las piezas tienen precio de referencia.
          </p>
        ) : (
          <p className="mt-gutter-xs flex items-start gap-gutter-xs text-body-sm text-warning">
            <Icono nombre="info" className="mt-gutter-xs size-4 shrink-0" />
            <span>
              {resumen.missing_prices.length === 0
                ? 'Precio parcial: no hay precio de referencia para todas las piezas.'
                : `Precio parcial: falta el precio de ${resumen.missing_prices
                    .map((pieza) => pieza.name)
                    .join(', ')}.`}
            </span>
          </p>
        )}
      </div>

      <div className={reticula ? 'min-w-0 p-gutter-lg' : claseTarjeta}>
        <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
          Consumo estimado
        </p>
        <p className={`mt-gutter-xs text-headline-md text-on-surface tabular-nums ${reticula ? 'break-words font-mono' : ''}`}>
          {resumen === null && !vacio ? '—' : formatearConsumo(resumen?.estimated_consumption_w)}
        </p>
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          {vacio
            ? 'Agrega piezas para consultar el consumo estimado.'
            : resumen === null
              ? estado === 'error' ? 'No disponible' : 'Consultando…'
              : resumen.consumption_partial
            ? 'Cálculo parcial: aún faltan piezas por considerar.'
            : 'El cálculo cubre las piezas de la configuración.'}
        </p>
      </div>
    </div>
  )
}
