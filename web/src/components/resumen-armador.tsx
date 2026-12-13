/**
 * Resumen denso bajo la tabla de espacios (ui/l3).
 *
 * TOTAL en mono, avance de precios sin nombres, consumo, estado global con
 * ícono y etiqueta visible. No calcula nada: solo presenta lo que responde la
 * API. El botón de guardar vive en el armador para ser el único primario.
 */
import type { components } from '../api/schema'
import {
  etiquetaEstado,
  type CompatibilityReport,
  type OverallStatus,
} from '../lib/compatibilidad'
import { formatearConsumo, formatearPrecio } from '../lib/format'
import { Icono, type IconoNombre } from './icon'

type ConfigurationSummary = components['schemas']['ConfigurationSummary']

const ICONO_ESTADO: Record<OverallStatus, IconoNombre> = {
  compatible: 'check',
  compatible_con_advertencias: 'warning',
  incompatible: 'error',
  incompleta: 'help',
}

export interface ResumenArmadorProps {
  resumen: ConfigurationSummary | null
  piezasCount: number
  estado?: 'cargando' | 'error'
  informe: CompatibilityReport | null
  estadoCompat?: 'cargando' | 'error'
}

export function ResumenArmador({
  resumen,
  piezasCount,
  estado,
  informe,
  estadoCompat,
}: ResumenArmadorProps) {
  const vacio = piezasCount === 0
  const conPrecio =
    resumen === null
      ? vacio
        ? 0
        : null
      : resumen.price_complete
        ? piezasCount
        : Math.max(0, piezasCount - resumen.missing_prices.length)

  return (
    <section aria-label="Resumen de la configuración" className="text-inverse-on-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
        <span className="text-label-xs tracking-widest uppercase">
          Total
        </span>
        <span className="min-w-0 break-words font-mono text-headline-lg-mobile leading-none text-accent tabular-nums">
          {resumen === null && !vacio ? '—' : formatearPrecio(resumen?.total_price)}
        </span>
      </div>

      <p className="mt-gutter-xs font-mono text-mono-sm tabular-nums">
        Parcial: {conPrecio === null ? '—' : conPrecio} de {piezasCount} con precio
      </p>

      <dl className="mt-gutter-sm flex flex-wrap items-baseline justify-between gap-gutter-sm border-t border-inverse-on-surface/30 pt-gutter-sm">
        <dt className="text-label-xs tracking-widest uppercase">
          Consumo
        </dt>
        <dd className="font-mono text-mono-md text-accent tabular-nums">
          {resumen === null && !vacio ? '—' : formatearConsumo(resumen?.estimated_consumption_w)}
        </dd>
      </dl>

      <div className="mt-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm border-t border-inverse-on-surface/30 pt-gutter-sm">
        <span className="text-label-xs tracking-widest uppercase">
          Compatibilidad
        </span>
        <EstadoGlobal
          informe={informe}
          vacio={vacio}
          estado={estadoCompat ?? (estado === 'error' ? 'error' : undefined)}
        />
      </div>
    </section>
  )
}

function EstadoGlobal({
  informe,
  vacio,
  estado,
}: {
  informe: CompatibilityReport | null
  vacio: boolean
  estado?: 'cargando' | 'error'
}) {
  if (informe !== null) {
    return (
      <span className="inline-flex items-center gap-gutter-xs text-label-lg">
        <Icono nombre={ICONO_ESTADO[informe.status]} className="size-4 shrink-0" />
        {etiquetaEstado(informe.status)}
      </span>
    )
  }

  if (vacio) {
    return (
      <span className="inline-flex items-center gap-gutter-xs text-label-lg">
        <Icono nombre="help" className="size-4" />
        Sin piezas
      </span>
    )
  }

  if (estado === 'error') {
    return (
      <span role="alert" className="inline-flex items-center gap-gutter-xs text-label-lg">
        <Icono nombre="error" className="size-4" />
        No disponible
      </span>
    )
  }

  return (
    <span role="status" className="inline-flex items-center gap-gutter-xs text-label-lg">
      <Icono nombre="info" className="size-4" />
      {estado === 'cargando' ? 'Validando…' : 'Sin validar'}
    </span>
  )
}
