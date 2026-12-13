/**
 * Reporte exportable de una configuración (spec 3.7).
 *
 * Presenta exactamente lo que devuelve `POST /reports/configurations`: piezas,
 * costo, compatibilidad, consumo y FPS. La web no calcula nada; todo FPS lleva
 * rango, etiqueta «Estimado» y confianza, y las fuentes se citan como «dataset».
 */
import type { components } from '../api/schema'
import { nombreCategoria } from '../lib/categories'
import { etiquetaEstado } from '../lib/compatibilidad'
import {
  etiquetaConfianza,
  etiquetaCuello,
  NOTA_ESTIMACION,
  textoRangoFps,
  type GameEstimate,
} from '../lib/fps'
import { formatearConsumo, formatearPrecio } from '../lib/format'
import { InformeCompatibilidad } from './compatibility-report'
import { Icono } from './icon'

const claseEtiqueta =
  'inline-flex items-center gap-gutter-xs border border-outline-variant px-gutter-sm py-gutter-xs text-label-sm'
const claseSeccion = 'min-w-0 border-b border-outline-variant p-gutter-md sm:p-gutter-lg'

type ConfigurationReport = components['schemas']['ConfigurationReport']
type PowerConsumption = components['schemas']['PowerConsumption']

const ETIQUETA_CONSUMO: Record<PowerConsumption['status'], string> = {
  completo: 'Cálculo completo',
  incompleto: 'Cálculo parcial',
  no_verificable: 'No verificable',
}

/** Documento imprimible con todos los datos del reporte. */
export function ReporteConfiguracion({ informe }: { informe: ConfigurationReport }) {
  const { configuration, compatibility } = informe
  const resumen = configuration.summary
  const notas = [...new Set([NOTA_ESTIMACION, ...informe.notes, ...informe.fps.notes])]

  return (
    <article aria-labelledby="reporte-titulo" className="grid border border-outline-variant bg-surface-container-lowest text-on-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] print:block">
      <header className="flex min-w-0 flex-col gap-gutter-md border-b border-outline-variant bg-surface-container-low p-gutter-md sm:p-gutter-lg lg:border-r lg:border-b-0">
        <h1 id="reporte-titulo" className="break-words text-headline-md text-on-surface">
          Reporte de configuración
        </h1>
        <p className="border-t border-outline-variant pt-gutter-md text-body-sm text-on-surface-variant">
          Enlace público: <span className="mt-gutter-xs block break-all font-mono text-on-surface">{configuration.public_id}</span>
        </p>
        <p className="max-w-prose text-body-sm text-on-surface-variant">
          Los FPS son estimados y provienen de datasets públicos. Las fuentes se citan como
          «dataset».
        </p>
      </header>

      <div className="min-w-0">
      <section
        aria-labelledby="reporte-resumen"
        className="grid border-b border-outline-variant sm:grid-cols-2"
      >
        <div className="border-b border-outline-variant p-gutter-md sm:border-r sm:border-b-0 sm:p-gutter-lg print:break-inside-avoid">
          <h2 id="reporte-resumen" className="text-label-sm tracking-widest text-on-surface-variant uppercase">
            Precio total
          </h2>
          <p className="mt-gutter-xs break-words font-mono text-headline-md text-on-surface tabular-nums">
            {formatearPrecio(resumen.total_price)}
          </p>
          {resumen.price_complete ? (
            <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
              Todas las piezas tienen precio de referencia.
            </p>
          ) : (
            <div className="mt-gutter-xs flex flex-col gap-gutter-xs">
              <p className="text-body-sm text-warning">Precio parcial</p>
              <p className="text-body-sm text-on-surface-variant">
                {resumen.missing_prices.length === 0
                  ? 'No hay precio de referencia para todas las piezas.'
                  : `Falta el precio de ${resumen.missing_prices
                      .map((pieza) => pieza.name)
                      .join(', ')}.`}
              </p>
            </div>
          )}
        </div>

        <div className="p-gutter-md sm:p-gutter-lg print:break-inside-avoid">
          <h2 className="text-label-sm tracking-widest text-on-surface-variant uppercase">
            Consumo estimado
          </h2>
          <p className="mt-gutter-xs font-mono text-headline-md text-on-surface tabular-nums">
            {formatearConsumo(compatibility.consumption.base_w)}
          </p>
          <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
            {ETIQUETA_CONSUMO[compatibility.consumption.status]}
            {' · '}
            Fuente mínima recomendada {formatearConsumo(compatibility.consumption.minimum_w)}
          </p>
          {compatibility.consumption.estimated ? (
            <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
              Estimado con los datos del catálogo.
            </p>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="reporte-piezas" className={`${claseSeccion} flex flex-col gap-gutter-sm`}>
        <h2 id="reporte-piezas" className="text-headline-md text-on-surface">
          Piezas
        </h2>
        {configuration.components.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant">
            Esta configuración no tiene piezas guardadas.
          </p>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Piezas de la configuración">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-outline-variant text-label-sm text-on-surface-variant">
                  <th scope="col" className="py-gutter-sm pr-gutter-sm">
                    Categoría
                  </th>
                  <th scope="col" className="py-gutter-sm pr-gutter-sm">
                    Pieza
                  </th>
                  <th scope="col" className="py-gutter-sm pr-gutter-sm text-right">
                    Cantidad
                  </th>
                  <th scope="col" className="py-gutter-sm text-right">
                    Precio
                  </th>
                </tr>
              </thead>
              <tbody>
                {configuration.components.map((pieza, indice) => (
                  <tr
                    key={`${pieza.category}-${pieza.component.id}-${indice}`}
                    className="border-b border-outline-variant align-top"
                  >
                    <td className="py-gutter-sm pr-gutter-sm text-on-surface-variant">
                      {nombreCategoria(pieza.category)}
                    </td>
                    <td className="py-gutter-sm pr-gutter-sm">
                      <span className="block text-on-surface">{pieza.component.name}</span>
                      <span className="block text-label-sm text-on-surface-variant">
                        {pieza.component.brand}
                      </span>
                    </td>
                    <td className="py-gutter-sm pr-gutter-sm text-right font-mono text-on-surface tabular-nums">
                      x{pieza.quantity}
                    </td>
                    <td className="py-gutter-sm text-right font-mono whitespace-nowrap text-on-surface tabular-nums">
                      {formatearPrecio(pieza.component.reference_price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="reporte-compatibilidad" className={`${claseSeccion} flex flex-col gap-gutter-sm print:break-inside-avoid`}>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <h2 id="reporte-compatibilidad" className="text-headline-md text-on-surface">
            Compatibilidad
          </h2>
          <span className={`${claseEtiqueta} bg-surface-container text-on-surface`}>
            <Icono
              nombre={
                compatibility.status === 'compatible'
                  ? 'check'
                  : compatibility.status === 'compatible_con_advertencias'
                    ? 'warning'
                    : compatibility.status === 'incompatible'
                      ? 'error'
                      : 'help'
              }
              className="size-4 shrink-0"
            />
            {etiquetaEstado(compatibility.status)}
          </span>
        </div>
        <InformeCompatibilidad
          formato="reporte"
          informe={compatibility}
          piezasCount={configuration.components.length}
        />
      </section>

      <section aria-labelledby="reporte-fps" className={`${claseSeccion} flex flex-col gap-gutter-sm`}>
        <h2 id="reporte-fps" className="text-headline-md text-on-surface">
          FPS estimados
        </h2>
        <p className="text-body-sm text-on-surface-variant">
          Resolución <span className="font-mono">{informe.fps.resolution}</span> · Calidad {informe.fps.quality}
        </p>
        {informe.fps.results.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant">
            Sin datos suficientes para estimar FPS con los juegos elegidos.
          </p>
        ) : (
          <ul className="divide-y divide-outline-variant border-y border-outline-variant">
            {informe.fps.results.map((resultado) => (
              <li key={resultado.game}>
                <ResultadoFps resultado={resultado} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="reporte-fuentes" className="flex flex-col gap-gutter-sm p-gutter-md sm:p-gutter-lg print:break-inside-avoid">
        <h2 id="reporte-fuentes" className="text-headline-md text-on-surface">
          Fuentes y notas
        </h2>
        <p className="text-body-sm text-on-surface-variant">
          Fuentes:{' '}
          <span className="font-mono text-on-surface">dataset</span>
        </p>
        <ul className="flex list-disc flex-col gap-gutter-xs pl-gutter-lg text-body-sm text-on-surface-variant">
          {notas.map((nota) => (
            <li key={nota}>{nota}</li>
          ))}
        </ul>
      </section>
      </div>
    </article>
  )
}

function ResultadoFps({ resultado }: { resultado: GameEstimate }) {
  const fps = resultado.fps
  const etiqueta = resultado.label
  const tieneFps = fps != null && etiqueta != null

  return (
    <div className="flex h-full min-w-0 flex-col gap-gutter-sm py-gutter-md print:break-inside-avoid">
      <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
        <h3 className="min-w-0 break-words text-title-md text-on-surface">{resultado.game}</h3>
        {tieneFps ? (
          <span className={`${claseEtiqueta} bg-primary-container text-on-primary-container`}>
            {etiqueta}
          </span>
        ) : (
          <span className={`${claseEtiqueta} bg-unverified-container text-on-unverified-container`}>
            Sin datos suficientes
          </span>
        )}
      </div>

      {tieneFps && fps != null ? (
        <>
          <p className="font-mono text-headline-md text-on-surface tabular-nums">{textoRangoFps(fps)}</p>
          <p className="text-label-sm text-on-surface-variant">
            {resultado.confidence != null
              ? etiquetaConfianza(resultado.confidence)
              : 'Confianza no informada'}
            {resultado.bottleneck != null
              ? ` · ${etiquetaCuello(resultado.bottleneck)}`
              : null}
          </p>
        </>
      ) : null}

      <p className="text-body-sm text-on-surface-variant">{resultado.bottleneck_note}</p>
      <p className="mt-auto text-body-sm text-on-surface-variant">{resultado.message}</p>
    </div>
  )
}
