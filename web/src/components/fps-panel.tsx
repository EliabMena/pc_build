/**
 * Panel de FPS (spec 3.5).
 *
 * Solo presenta el informe del simulador: rango, etiqueta "Estimado",
 * confianza, clasificación, cuello de botella y datos faltantes. La web no
 * estima FPS: si la API no devuelve rango y etiqueta, aquí no aparece un FPS.
 */
import {
  etiquetaClasificacion,
  etiquetaConfianza,
  etiquetaCuello,
  etiquetaOrigen,
  NOTA_ESTIMACION,
  pasoClasificacion,
  textoRangoFps,
  type Classification,
  type GameEstimate,
  type SimulationReport,
} from '../lib/fps'
import { nombreCategoria } from '../lib/categories'
import { Icono, type IconoNombre } from './icon'
import { claseBotonSecundario, claseInsignia, claseTarjeta } from './ui'

type EstadoPanel = 'cargando' | 'error'

interface PanelFpsProps {
  informe: SimulationReport | null
  estado?: EstadoPanel
  onReintentar?: () => void
}

const PASOS_CLASIFICACION = [
  'Injugable',
  'Jugable',
  'Fluido',
  'Alta tasa de refresco',
] as const

const ESTILO_CLASIFICACION: Record<
  Classification,
  { relleno: string; texto: string; icono: IconoNombre }
> = {
  injugable: { relleno: 'bg-error', texto: 'text-error', icono: 'error' },
  jugable: { relleno: 'bg-warning', texto: 'text-warning', icono: 'info' },
  fluido: { relleno: 'bg-success', texto: 'text-success', icono: 'check' },
  alta_tasa_refresco: { relleno: 'bg-info', texto: 'text-info', icono: 'chart' },
}

/** Resultado del simulador para los juegos elegidos. */
export function PanelFps({ informe, estado, onReintentar }: PanelFpsProps) {
  const notas = informe === null ? [NOTA_ESTIMACION] : [...new Set([NOTA_ESTIMACION, ...informe.notes])]

  return (
    <div className="flex flex-col gap-gutter-md">
      {contenido(estado, informe, onReintentar)}

      <section aria-labelledby="notas-fps" className="text-body-sm text-on-surface-variant">
        <h3 id="notas-fps" className="mb-gutter-xs text-label-lg text-on-surface">
          Sobre estos valores
        </h3>
        <ul className="flex list-disc flex-col gap-gutter-xs pl-gutter-lg">
          {notas.map((nota) => (
            <li key={nota}>{nota}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function contenido(
  estado: EstadoPanel | undefined,
  informe: SimulationReport | null,
  onReintentar?: () => void,
) {
  if (estado === 'cargando') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-gutter-sm rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md text-body-sm text-on-surface-variant"
      >
        <span
          aria-hidden="true"
          className="size-5 animate-spin rounded-full border-2 border-outline-variant border-t-primary"
        />
        <span>Estimando FPS…</span>
      </div>
    )
  }

  if (estado === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-col gap-gutter-sm rounded-xl border border-error bg-error-container p-gutter-md text-on-error-container"
      >
        <div className="flex items-start gap-gutter-sm">
          <Icono nombre="error" className="mt-gutter-xs size-5 shrink-0" />
          <div>
            <p className="text-body-sm font-semibold">No se pudieron estimar los FPS</p>
            <p className="mt-gutter-xs text-body-sm">
              Revisa la conexión e inténtalo de nuevo.
            </p>
          </div>
        </div>
        {onReintentar === undefined ? null : (
          <button
            type="button"
            className={`${claseBotonSecundario} w-fit`}
            onClick={onReintentar}
          >
            Reintentar
          </button>
        )}
      </div>
    )
  }

  if (informe === null) {
    return (
      <div className="flex flex-col gap-gutter-xs rounded-xl border border-dashed border-outline bg-surface-container-low p-gutter-md">
        <p className="text-body-sm text-on-surface-variant">
          Elige al menos un juego para ver su rango estimado.
        </p>
      </div>
    )
  }

  return (
    <>
      {informe.missing.length > 0 ? (
        <div className="flex flex-col gap-gutter-sm rounded-xl border border-dashed border-outline bg-surface-container-low p-gutter-md">
          <p className="flex items-center gap-gutter-xs text-label-lg text-on-surface">
            <Icono nombre="info" className="size-4 shrink-0" />
            Faltan piezas para estimar los FPS
          </p>
          <p className="text-body-sm text-on-surface-variant">
            Completa estas piezas en el armador para que la API pueda estimar el rendimiento.
          </p>
          <ul className="flex flex-wrap gap-gutter-xs">
            {informe.missing.map((categoria) => (
              <li key={categoria}>
                <a
                  href={`/catalogo?categoria=${categoria}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-outline-variant bg-surface-container-lowest px-gutter-md text-label-lg text-on-surface"
                >
                  Elegir {nombreCategoria(categoria)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {informe.results.length === 0 ? (
        <p className="text-body-sm text-on-surface-variant">
          La API no devolvió resultados para los juegos elegidos.
        </p>
      ) : (
        <ul className="grid gap-gutter-md md:grid-cols-2">
          {informe.results.map((resultado) => (
            <li key={resultado.game}>
              <ResultadoJuego resultado={resultado} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function ResultadoJuego({ resultado }: { resultado: GameEstimate }) {
  const fps = resultado.fps
  const etiqueta = resultado.label
  const tieneFps = fps != null && etiqueta != null

  return (
    <div className={`${claseTarjeta} flex h-full flex-col gap-gutter-sm`}>
      <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
        <h3 className="text-title-md text-on-surface">{resultado.game}</h3>
        {tieneFps ? (
          <span className={`${claseInsignia} bg-primary-container text-on-primary-container`}>
            {etiqueta}
          </span>
        ) : (
          <span className={`${claseInsignia} bg-unverified-container text-on-unverified-container`}>
            Sin datos suficientes
          </span>
        )}
      </div>

      {tieneFps && fps != null ? (
        <>
          <p className="text-headline-md text-on-surface tabular-nums">
            {textoRangoFps(fps)}
          </p>
          <p className="text-label-sm text-on-surface-variant">
            {etiquetaOrigen(resultado.origin)}
            {resultado.confidence != null
              ? ` · ${etiquetaConfianza(resultado.confidence)}`
              : ' · Confianza no informada'}
          </p>

          {resultado.classification != null ? (
            <BarraClasificacion clasificacion={resultado.classification} />
          ) : null}

          {resultado.bottleneck != null ? (
            <p className="text-body-sm text-on-surface">
              <span className="text-on-surface-variant">Cuello de botella: </span>
              {etiquetaCuello(resultado.bottleneck)}
            </p>
          ) : null}
        </>
      ) : null}

      <p className="text-body-sm text-on-surface-variant">{resultado.bottleneck_note}</p>
      <p className="mt-auto text-body-sm text-on-surface-variant">{resultado.message}</p>
    </div>
  )
}

function BarraClasificacion({
  clasificacion,
}: {
  clasificacion: NonNullable<GameEstimate['classification']>
}) {
  const activo = pasoClasificacion(clasificacion)
  const estilo = ESTILO_CLASIFICACION[clasificacion]

  return (
    <div className="flex flex-col gap-gutter-xs">
      <div aria-hidden="true" className="flex gap-gutter-xs">
        {PASOS_CLASIFICACION.map((paso, indice) => (
          <span
            key={paso}
            aria-hidden="true"
            className={`h-2 flex-1 rounded-full ${
              indice <= activo ? estilo.relleno : 'bg-surface-container-high'
            }`}
          />
        ))}
      </div>
      <p className={`flex items-center gap-gutter-xs text-label-sm ${estilo.texto}`}>
        <Icono nombre={estilo.icono} className="size-4" />
        {etiquetaClasificacion(clasificacion)}
      </p>
    </div>
  )
}
