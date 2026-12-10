/**
 * Fila de espacio del armador (ui/l3).
 *
 * Tabla densa: número, categoría, nombre truncado y precio mono. La fila abre
 * el modal «Cambiar pieza»; quitar es un enlace aparte para no anidar
 * controles. El estado va solo con ícono (tooltip + `aria-label`); la etiqueta
 * visible vive en el panel de mensajes y en el resumen.
 */
import {
  etiquetaSeveridad,
  iconoSeveridad,
  type Severity,
} from '../lib/compatibilidad'
import { formatearPrecio } from '../lib/format'
import type { PiezaElegida } from '../lib/mi-configuracion'
import { Icono } from './icon'

const TEXTO_SEVERIDAD: Record<Severity, string> = {
  error: 'text-error',
  advertencia: 'text-warning',
  no_verificable: 'text-unverified',
  informacion: 'text-on-surface-variant',
}

export interface FilaEspacioProps {
  /** Posición visible, desde 1. */
  indice: number
  categoria: string
  pieza?: PiezaElegida
  severidad?: Severity
  alAbrir: () => void
  alQuitar?: () => void
  alCambiarCantidad?: (cantidad: number) => void
}

function numeroFila(indice: number): string {
  return String(indice).padStart(2, '0')
}

export function FilaEspacio({
  indice,
  categoria,
  pieza,
  severidad,
  alAbrir,
  alQuitar,
  alCambiarCantidad,
}: FilaEspacioProps) {
  if (pieza === undefined) {
    return (
      <li className="flex h-fila-espacio items-stretch border-b border-outline-variant">
        <button
          type="button"
          onClick={alAbrir}
          aria-haspopup="dialog"
          aria-label={`Elegir ${categoria}`}
          className="group flex min-w-0 flex-1 items-center gap-gutter-sm px-gutter-sm text-left transition-colors duration-150 hover:bg-primary hover:text-on-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span className="w-5 shrink-0 font-mono text-label-xs text-on-surface-variant tabular-nums group-hover:text-on-primary">
            {numeroFila(indice)}
          </span>
          <span className="truncate text-label-xs tracking-widest text-on-surface-variant uppercase group-hover:text-on-primary">
            {categoria}
          </span>
          <span className="ml-auto shrink-0 text-body-sm text-on-surface group-hover:text-on-primary">
            Elegir +
          </span>
        </button>
      </li>
    )
  }

  const precio = formatearPrecio(pieza.reference_price)
  const sinPrecio = typeof pieza.reference_price !== 'number'
  const ajustable = pieza.category === 'memory' || pieza.category === 'storage'

  return (
    <li className="flex h-fila-espacio items-stretch border-b border-outline-variant">
      <button
        type="button"
        onClick={alAbrir}
        aria-haspopup="dialog"
        aria-label={`Cambiar pieza: ${pieza.name}${
          severidad === undefined ? '' : `. ${etiquetaSeveridad(severidad)}`
        }`}
        title="Cambiar pieza"
        data-foco-pieza={pieza.id}
        className="group flex min-w-0 flex-1 items-center gap-gutter-sm px-gutter-sm text-left transition-colors duration-150 hover:bg-primary hover:text-on-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span className="w-5 shrink-0 font-mono text-label-xs text-on-surface-variant tabular-nums group-hover:text-on-primary">
          {numeroFila(indice)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          <span className="flex items-center justify-between gap-gutter-sm">
            <span className="truncate text-label-xs tracking-widest text-on-surface-variant uppercase group-hover:text-on-primary">
              {categoria}
            </span>
            <span
              className={`shrink-0 font-mono text-mono-sm tabular-nums ${
                sinPrecio ? 'text-on-surface-variant' : 'text-on-surface'
              } group-hover:text-on-primary`}
            >
              {precio}
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-gutter-xs">
            <span className="truncate text-body-sm text-on-surface group-hover:text-on-primary" title={pieza.name}>
              {pieza.name}
            </span>
            {severidad === undefined ? null : (
              <span
                role="img"
                aria-label={etiquetaSeveridad(severidad)}
                title={etiquetaSeveridad(severidad)}
                className={`shrink-0 ${TEXTO_SEVERIDAD[severidad]} group-hover:text-on-primary`}
              >
                <Icono nombre={iconoSeveridad(severidad)} className="size-4" />
              </span>
            )}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-gutter-xs pr-gutter-xs">
        {ajustable && alCambiarCantidad !== undefined ? (
          <div className="flex h-11 items-center border border-outline-variant">
            <button
              type="button"
              aria-label={`Quitar una unidad de ${pieza.name}`}
              disabled={pieza.quantity <= 1}
              onClick={() => alCambiarCantidad(pieza.quantity - 1)}
              className="flex h-11 w-8 items-center justify-center text-label-lg text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:text-on-surface-variant"
            >
              −
            </button>
            <span className="w-6 text-center font-mono text-mono-sm text-on-surface tabular-nums">
              {pieza.quantity}
            </span>
            <button
              type="button"
              aria-label={`Agregar una unidad de ${pieza.name}`}
              disabled={pieza.quantity >= 32767}
              onClick={() => alCambiarCantidad(pieza.quantity + 1)}
              className="flex h-11 w-8 items-center justify-center text-label-lg text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:text-on-surface-variant"
            >
              +
            </button>
          </div>
        ) : null}
        {alQuitar === undefined ? null : (
          <button
            type="button"
            onClick={alQuitar}
            aria-label={`Quitar ${pieza.name}`}
            className="inline-flex min-h-11 items-center px-gutter-xs text-label-xs text-on-surface-variant underline decoration-outline-variant underline-offset-4 transition-colors duration-150 hover:text-error focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Quitar
          </button>
        )}
      </div>
    </li>
  )
}
