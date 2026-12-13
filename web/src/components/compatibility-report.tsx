/**
 * Informe de compatibilidad en vivo (spec 3.4).
 *
 * Solo presenta el informe de la API: estado global, resultados agrupados por
 * gravedad, explicación, piezas afectadas y datos faltantes. La web no calcula
 * compatibilidad ni convierte un dato faltante en compatible.
 */
import {
  agruparPorSeveridad,
  etiquetaEstado,
  type CompatibilityReport,
  type OverallStatus,
  type Severity,
} from '../lib/compatibilidad'
import { Icono } from './icon'
import { claseBotonSecundario, claseInsignia } from './ui'

type EstadoInforme = 'cargando' | 'error'

const CLASE_ESTADO: Record<OverallStatus, string> = {
  compatible: 'bg-success-container text-on-success-container',
  compatible_con_advertencias: 'bg-warning-container text-on-warning-container',
  incompatible: 'bg-error-container text-on-error-container',
  incompleta: 'bg-unverified-container text-on-unverified-container',
}

const DESCRIPCION_ESTADO: Record<OverallStatus, string> = {
  compatible: 'Todas las reglas aplicables se cumplen.',
  compatible_con_advertencias: 'Funciona, pero hay advertencias que conviene revisar.',
  incompatible: 'Hay al menos un problema que impide usar la configuración tal como está.',
  incompleta: 'Faltan piezas o datos: la compatibilidad no está confirmada.',
}

const CLASE_GRUPO: Record<Severity, string> = {
  error: 'text-error',
  advertencia: 'text-warning',
  no_verificable: 'text-unverified',
  informacion: 'text-info',
}

const ICONO_GRUPO: Record<Severity, 'error' | 'warning' | 'help' | 'info'> = {
  error: 'error',
  advertencia: 'warning',
  no_verificable: 'help',
  informacion: 'info',
}

interface InformeCompatibilidadProps {
  informe: CompatibilityReport | null
  piezasCount: number
  estado?: EstadoInforme
  alReintentar?: () => void
  formato?: 'panel' | 'reporte'
}

/** Panel del estado global y los resultados del validador. */
export function InformeCompatibilidad({
  informe,
  piezasCount,
  estado,
  alReintentar,
  formato = 'panel',
}: InformeCompatibilidadProps) {
  if (piezasCount === 0) {
    return (
      <div className={`flex flex-col gap-gutter-xs border bg-surface-container-low p-gutter-md ${formato === 'reporte' ? 'border-outline-variant' : 'rounded-xl border-dashed border-outline'}`}>
        <p className="text-body-sm text-on-surface-variant">
          Agrega piezas para validar la compatibilidad. Cada cambio se vuelve a consultar con la
          API.
        </p>
      </div>
    )
  }

  if (informe === null) {
    const fallo = estado === 'error'
    return (
      <div
        role={fallo ? 'alert' : 'status'}
        className={`flex flex-col gap-gutter-sm border p-gutter-md text-body-sm ${formato === 'panel' ? 'rounded-xl' : ''} ${
          fallo
            ? 'border-error bg-error-container text-on-error-container'
            : 'border-outline-variant bg-surface-container-low text-on-surface-variant'
        }`}
      >
        <div className="flex items-start gap-gutter-sm">
          <Icono nombre={fallo ? 'error' : 'info'} className="mt-gutter-xs size-5 shrink-0" />
          <div>
            <p className="font-semibold">{fallo ? 'No disponible' : 'Validando compatibilidad…'}</p>
            <p className="mt-gutter-xs">
              {fallo
                ? 'No se pudo consultar la compatibilidad. Revisa la conexión e inténtalo de nuevo.'
                : 'La API está revisando las reglas de la configuración.'}
            </p>
          </div>
        </div>
        {fallo && alReintentar !== undefined ? (
          <button
            type="button"
            className={`${claseBotonSecundario} w-fit`}
            onClick={alReintentar}
          >
            Reintentar
          </button>
        ) : null}
      </div>
    )
  }

  const grupos = agruparPorSeveridad(informe.results)

  return (
    <div className={formato === 'reporte' ? 'flex flex-col gap-gutter-md' : 'flex flex-col gap-gutter-md rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md'}>
      <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
        <p className="max-w-prose text-body-sm text-on-surface-variant">
          {DESCRIPCION_ESTADO[informe.status]}
        </p>
        <span
          className={`${formato === 'reporte' ? 'inline-flex items-center gap-gutter-xs border border-outline-variant px-gutter-sm py-gutter-xs' : claseInsignia} text-label-lg ${
            CLASE_ESTADO[informe.status]
          }`}
        >
          <Icono
            nombre={
              informe.status === 'compatible'
                ? 'check'
                : informe.status === 'compatible_con_advertencias'
                  ? 'warning'
                  : informe.status === 'incompatible'
                    ? 'error'
                    : 'help'
            }
            className="size-4 shrink-0"
          />
          {etiquetaEstado(informe.status)}
        </span>
      </div>

      {grupos.length === 0 ? (
        <p className="text-body-sm text-on-surface-variant">
          La API no devolvió resultados de reglas para esta configuración.
        </p>
      ) : (
        <div className="flex flex-col gap-gutter-lg">
          {grupos.map((grupo) => (
            <section key={grupo.severity} aria-labelledby={`compat-${grupo.severity}`}>
              <h3
                id={`compat-${grupo.severity}`}
                className={`flex items-center gap-gutter-xs text-label-lg ${CLASE_GRUPO[grupo.severity]}`}
              >
                <Icono nombre={ICONO_GRUPO[grupo.severity]} className="size-4" />
                {grupo.etiqueta}
                <span className={`${formato === 'reporte' ? 'font-mono tabular-nums' : ''} text-body-sm text-on-surface-variant`}>
                  ({grupo.resultados.length})
                </span>
              </h3>

              {grupo.severity === 'no_verificable' ? (
                <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
                  Falta un dato para verificar estas reglas. No significa que sean compatibles.
                </p>
              ) : null}

              <ul className="mt-gutter-sm flex flex-col gap-gutter-sm">
                {grupo.resultados.map((resultado) => (
                  <li key={`${resultado.rule}-${resultado.code}`} className={`flex flex-col gap-gutter-xs ${formato === 'reporte' ? 'border-t border-outline-variant pt-gutter-sm' : ''}`}>
                    <p className="text-body-sm text-on-surface">{resultado.message}</p>
                    {resultado.components.length > 0 ? (
                      <ul aria-label="Piezas involucradas" className="flex flex-wrap gap-gutter-xs">
                        {resultado.components.map((pieza) => (
                          <li
                            key={`${pieza.category}-${pieza.component_id}`}
                            className={formato === 'reporte' ? 'text-body-sm text-on-surface-variant after:mx-gutter-xs after:content-["/"] last:after:content-none' : 'inline-flex items-center rounded bg-surface-container px-gutter-sm py-gutter-xs text-label-sm text-on-surface'}
                          >
                            {pieza.name}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {resultado.missing_data.length > 0 ? (
                      <p className="text-body-sm text-unverified">
                        Para verificar esta regla falta {resultado.missing_data.join(', ')}.
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
