/**
 * Tabla comparativa y sugerencias de costo-beneficio (spec 3.6).
 *
 * Solo presenta el informe de la API: precio total, precio por FPS y por punto,
 * compatibilidad, datos faltantes y alternativas. La web no calcula relaciones
 * ni decide compatibilidad; aplicar una sugerencia revalida contra la API.
 */
import type { ReactNode } from 'react'
import type { components } from '../api/schema'
import { etiquetaEstado } from '../lib/compatibilidad'
import {
  etiquetaEstadoPrecio,
  formatearPrecioPorFps,
  formatearPrecioPorPunto,
  hayDiferencia,
  mejoresIndices,
  mejoresPrecioPorFps,
  motivoNoComparablePunto,
  piezaRendimiento,
  type Suggestion,
  type ValueComparisonReport,
  type ValueReport,
  type VeredictoRevalidacion,
} from '../lib/costo-beneficio'
import { nombreCategoria } from '../lib/categories'
import { etiquetaConfianza, NOTA_ESTIMACION, textoRangoFps } from '../lib/fps'
import { formatearPrecio } from '../lib/format'
import { Icono } from './icon'
import { claseBotonSecundario, claseInsignia, claseTarjeta } from './ui'

type OverallStatus = components['schemas']['OverallStatus']

const CLASE_COMPATIBILIDAD: Record<OverallStatus, string> = {
  compatible: 'bg-success-container text-on-success-container',
  compatible_con_advertencias: 'bg-warning-container text-on-warning-container',
  incompatible: 'bg-error-container text-on-error-container',
  incompleta: 'bg-unverified-container text-on-unverified-container',
}

function etiquetaConfiguracion(etiquetas: readonly string[], indice: number): string {
  return etiquetas[indice] ?? `Configuración ${indice + 1}`
}

function etiquetaJuego(reportes: readonly ValueReport[], indiceJuego: number): string {
  return reportes[0]?.games[indiceJuego]?.game ?? `Juego ${indiceJuego + 1}`
}

interface TablaComparativaProps {
  informe: ValueComparisonReport
  etiquetas: readonly string[]
  vigente?: boolean
}

/** Comparación lado a lado con las diferencias resaltadas. */
export function TablaComparativa({
  informe,
  etiquetas,
  vigente = true,
}: TablaComparativaProps) {
  const reportes = informe.configurations
  const juegos = reportes[0]?.games ?? []
  const hayPreciosFaltantes = reportes.some(
    (reporte) => reporte.missing_prices.length > 0,
  )
  const motivoPunto = motivoNoComparablePunto(reportes)

  return (
    <div className="flex flex-col gap-gutter-md">
      <p className="text-body-sm text-on-surface-variant md:hidden">
        Desliza horizontalmente para ver todas las configuraciones.
      </p>
      <div
        role="region"
        aria-label="Tabla comparativa"
        aria-busy={!vigente}
        tabIndex={0}
        className="w-full overflow-x-auto rounded border border-outline-variant border-t-2 border-t-outline bg-surface-container-lowest"
      >
        <table className="w-full min-w-full border-collapse text-left">
          <caption className="sr-only">
            Comparación de {reportes.length} configuraciones por costo y rendimiento
          </caption>
          <thead className="border-b border-outline-variant bg-surface-container-low">
            <tr>
              <th
                scope="col"
                className="px-gutter-md py-gutter-sm text-label-sm tracking-widest text-on-surface-variant uppercase"
              >
                Atributo
              </th>
              {reportes.map((_reporte, indice) => (
                <th
                  key={indice}
                  scope="col"
                  className="px-gutter-md py-gutter-sm text-title-md text-on-surface"
                >
                  {etiquetaConfiguracion(etiquetas, indice)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            <FilaTabla
              etiqueta="Compatibilidad"
              valores={reportes.map((reporte) => reporte.compatibility)}
              celdas={reportes.map((reporte) => (
                <span
                  key={reporte.compatibility}
                  className={`${claseInsignia} ${CLASE_COMPATIBILIDAD[reporte.compatibility]}`}
                >
                  {etiquetaEstado(reporte.compatibility)}
                </span>
              ))}
            />

            <FilaTabla
              etiqueta="Precio total"
              valores={reportes.map((reporte) => reporte.total_price)}
              celdas={reportes.map((reporte) => formatearPrecio(reporte.total_price))}
            />

            <FilaTabla
              etiqueta="Precio por punto"
              valores={reportes.map((reporte) => reporte.price_per_point)}
              celdas={reportes.map((reporte) =>
                formatearPrecioPorPunto(reporte.price_per_point),
              )}
              mejores={
                vigente && motivoPunto === null
                  ? mejoresIndices(reportes.map((reporte) => reporte.price_per_point))
                  : []
              }
            />

            {juegos.map((_juego, indiceJuego) => {
              const precios = reportes.map(
                (reporte) => reporte.games[indiceJuego]?.price_per_fps,
              )
              return (
                <FilaTabla
                  key={`precio-fps-${indiceJuego}`}
                  etiqueta={`Precio por FPS · ${etiquetaJuego(reportes, indiceJuego)}`}
                  valores={precios}
                  celdas={precios.map((precio) => formatearPrecioPorFps(precio))}
                  mejores={
                    vigente ? mejoresPrecioPorFps(reportes, indiceJuego) : []
                  }
                />
              )
            })}

            {juegos.map((_juego, indiceJuego) => {
              const valores = reportes.map(
                (reporte) => reporte.games[indiceJuego]?.fps ?? null,
              )
              return (
                <FilaTabla
                  key={`fps-${indiceJuego}`}
                  etiqueta={`FPS estimado · ${etiquetaJuego(reportes, indiceJuego)}`}
                  valores={valores.map((fps) =>
                    fps === null ? null : `${fps.min}-${fps.max}`,
                  )}
                  celdas={reportes.map((reporte) =>
                    celdaFps(reporte.games[indiceJuego]),
                  )}
                />
              )
            })}

            <FilaTabla
              etiqueta="Procesador"
              valores={reportes.map((reporte) => textoPieza(reporte, 'cpu'))}
              celdas={reportes.map((reporte) => celdaPieza(reporte, 'cpu'))}
            />

            <FilaTabla
              etiqueta="Tarjeta gráfica"
              valores={reportes.map((reporte) => textoPieza(reporte, 'gpu'))}
              celdas={reportes.map((reporte) => celdaPieza(reporte, 'gpu'))}
            />

            <FilaTabla
              etiqueta="Estado de precios"
              valores={reportes.map((reporte) => reporte.price_status)}
              celdas={reportes.map((reporte) => etiquetaEstadoPrecio(reporte.price_status))}
            />

            {hayPreciosFaltantes ? (
              <FilaTabla
                etiqueta="Piezas sin precio"
                valores={reportes.map((reporte) =>
                  reporte.missing_prices.map((pieza) => pieza.name).join(', ') || 'Ninguna',
                )}
                celdas={reportes.map((reporte) =>
                  reporte.missing_prices.length === 0 ? (
                    'Ninguna'
                  ) : (
                    <ul key={reporte.label ?? 'config'} className="flex flex-col gap-gutter-xs">
                      {reporte.missing_prices.map((pieza) => (
                        <li key={`${pieza.category}-${pieza.component_id}`}>
                          <span className="text-body-sm text-warning">{pieza.name}</span>
                          <span className="text-label-sm text-on-surface-variant">
                            {' '}
                            · {pieza.reason}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ),
                )}
              />
            ) : null}
          </tbody>
        </table>
      </div>

      {motivoPunto !== null ? (
        <p className="flex items-start gap-gutter-xs text-body-sm text-warning">
          <Icono nombre="info" className="mt-gutter-xs size-4 shrink-0" />
          <span>{motivoPunto}</span>
        </p>
      ) : null}

      <section aria-labelledby="notas-valor" className="text-body-sm text-on-surface-variant">
        <h3
          id="notas-valor"
          className="mb-gutter-xs text-label-sm text-on-surface-variant uppercase"
        >
          Sobre estos cálculos
        </h3>
        <ul className="flex list-disc flex-col gap-gutter-xs pl-gutter-lg">
          {[...new Set([NOTA_ESTIMACION, ...informe.notes])].map((nota) => (
            <li key={nota}>{nota}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}

interface FilaTablaProps {
  etiqueta: string
  valores: readonly unknown[]
  celdas: readonly ReactNode[]
  mejores?: readonly number[]
}

function FilaTabla({ etiqueta, valores, celdas, mejores = [] }: FilaTablaProps) {
  const difiere = hayDiferencia(valores)
  return (
    <tr>
      <th
        scope="row"
        className={`px-gutter-md py-gutter-sm align-top text-body-md font-semibold text-on-surface ${
          difiere ? 'border-l-2 border-outline' : ''
        }`}
      >
        <span className="flex flex-wrap items-center gap-gutter-xs">
          {etiqueta}
          {difiere ? (
            <span className="inline-flex items-center gap-gutter-xs text-label-sm text-secondary">
              <Icono nombre="info" className="size-3" />
              Difiere
            </span>
          ) : null}
        </span>
      </th>
      {celdas.map((celda, indice) => (
        <td
          key={indice}
          className="px-gutter-md py-gutter-sm align-top text-body-sm text-on-surface tabular-nums"
        >
          <div className="flex flex-wrap items-center gap-gutter-xs">
            {celda}
            {mejores.includes(indice) ? (
              <span className={`${claseInsignia} bg-success-container text-on-success-container`}>
                <Icono nombre="check" className="size-3" />
                Mejor
              </span>
            ) : null}
          </div>
        </td>
      ))}
    </tr>
  )
}

function textoPieza(reporte: ValueReport, categoria: 'cpu' | 'gpu'): string {
  const pieza = piezaRendimiento(reporte, categoria)
  return pieza.motivo === null ? pieza.nombre : `${pieza.nombre}: ${pieza.motivo}`
}

function celdaPieza(reporte: ValueReport, categoria: 'cpu' | 'gpu'): ReactNode {
  const pieza = piezaRendimiento(reporte, categoria)
  return pieza.motivo === null ? (
    pieza.nombre
  ) : (
    <span className="flex flex-col gap-gutter-xs">
      <span className="text-on-surface">{pieza.nombre}</span>
      <span className="text-label-sm text-warning">{pieza.motivo}</span>
    </span>
  )
}

function celdaFps(juego: ValueReport['games'][number] | undefined): ReactNode {
  if (
    juego === undefined ||
    juego.status !== 'ok' ||
    juego.fps == null ||
    juego.label == null
  ) {
    return <span className="text-on-surface-variant">Sin datos suficientes</span>
  }
  return (
    <div className="flex flex-wrap items-center gap-gutter-xs">
      <span className="text-body-md font-semibold text-on-surface">
        {textoRangoFps(juego.fps)}
      </span>
      <span className={`${claseInsignia} bg-primary-container text-on-primary-container`}>
        {juego.label}
      </span>
      <span className="text-label-sm text-on-surface-variant">
        {juego.confidence != null ? etiquetaConfianza(juego.confidence) : 'Confianza no informada'}
      </span>
    </div>
  )
}

interface SugerenciasValorProps {
  informe: ValueComparisonReport
  etiquetas: readonly string[]
  alAplicar: (indice: number, sugerencia: Suggestion) => void
  aplicando?: boolean
}

/** Alternativas compatibles con un clic; se revalidan al aplicarlas. */
export function SugerenciasValor({
  informe,
  etiquetas,
  alAplicar,
  aplicando = false,
}: SugerenciasValorProps) {
  const conSugerencias = informe.configurations.flatMap((reporte, indice) =>
    reporte.suggestions.map((sugerencia) => ({ indice, sugerencia })),
  )

  return (
    <section aria-labelledby="sugerencias-valor" className="flex flex-col gap-gutter-sm">
      <div>
        <h2 id="sugerencias-valor" className="text-title-md text-on-surface">
          Sugerencias aplicables con un clic
        </h2>
        <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
          Los cambios se aplican a esta comparación y no modifican la configuración guardada. Se
          revalida la compatibilidad al aplicar.
        </p>
      </div>

      {conSugerencias.length === 0 ? (
        <div className="rounded-xl border border-dashed border-outline bg-surface-container-low p-gutter-md">
          <p className="text-body-sm text-on-surface-variant">
            No hay sugerencias compatibles para estas configuraciones con las piezas y precios
            disponibles.
          </p>
        </div>
      ) : (
        <ul className="grid gap-gutter-md md:grid-cols-2 lg:grid-cols-3">
          {conSugerencias.map(({ indice, sugerencia }) => (
            <li
              key={`${indice}-${sugerencia.category}-${sugerencia.alternative.component_id}`}
              className={`${claseTarjeta} flex flex-col gap-gutter-sm`}
            >
              <div className="flex flex-wrap items-center justify-between gap-gutter-xs">
                <span className={`${claseInsignia} bg-surface-container text-on-surface-variant`}>
                  {etiquetaConfiguracion(etiquetas, indice)}
                </span>
                <span className="text-label-sm text-on-surface-variant">
                  {nombreCategoria(sugerencia.category)}
                </span>
              </div>

              <p className="text-title-md text-on-surface">{sugerencia.alternative.name}</p>
              <p className="text-body-sm text-on-surface-variant">{sugerencia.message}</p>

              <dl className="flex flex-col gap-gutter-xs text-body-sm">
                <div className="flex items-baseline justify-between gap-gutter-sm">
                  <dt className="text-on-surface-variant">Precio actual</dt>
                  <dd className="text-on-surface tabular-nums">
                    {formatearPrecio(sugerencia.current.reference_price)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-gutter-sm">
                  <dt className="text-on-surface-variant">Precio alternativo</dt>
                  <dd className="text-on-surface tabular-nums">
                    {formatearPrecio(sugerencia.alternative.reference_price)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-gutter-sm">
                  <dt className="text-on-surface-variant">Precio por punto</dt>
                  <dd className="text-on-surface tabular-nums">
                    {formatearPrecioPorPunto(sugerencia.alternative.price_per_point)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-gutter-xs">
                <span
                  className={`${claseInsignia} ${CLASE_COMPATIBILIDAD[sugerencia.compatibility]}`}
                >
                  {etiquetaEstado(sugerencia.compatibility)}
                </span>
              </div>

              <button
                type="button"
                className={`${claseBotonSecundario} mt-auto`}
                disabled={aplicando}
                onClick={() => alAplicar(indice, sugerencia)}
                aria-label={`Aplicar ${sugerencia.alternative.name} en ${etiquetaConfiguracion(etiquetas, indice)}`}
              >
                {aplicando ? 'Aplicando…' : 'Aplicar sugerencia'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

interface PanelRevalidacionProps {
  mensaje: string
  veredicto: VeredictoRevalidacion
  puedeDeshacer: boolean
  alDeshacer: () => void
  alReintentar?: () => void
}

/**
 * Estado de la revalidación posterior a una sugerencia.
 *
 * Solo afirma «revalidada» cuando la consulta vigente confirmó la
 * compatibilidad; mientras carga o si falla lo dice sin inventar un veredicto.
 */
export function PanelRevalidacion({
  mensaje,
  veredicto,
  puedeDeshacer,
  alDeshacer,
  alReintentar,
}: PanelRevalidacionProps) {
  const confirmada = veredicto.tipo === 'confirmada'
  const compatible =
    confirmada &&
    (veredicto.compatibilidad === 'compatible' ||
      veredicto.compatibilidad === 'compatible_con_advertencias')
  const fallo =
    veredicto.tipo === 'error' ||
    (confirmada && veredicto.compatibilidad === 'incompatible')

  const clasePanel = fallo
    ? 'border-error bg-error-container text-on-error-container'
    : compatible
      ? 'border-success bg-success-container text-on-success-container'
      : confirmada
        ? 'border-warning bg-warning-container text-on-warning-container'
        : 'border-outline-variant bg-surface-container-low'

  return (
    <div
      role={fallo ? 'alert' : 'status'}
      aria-live="polite"
      className={`flex flex-col gap-gutter-sm rounded-xl border p-gutter-md ${clasePanel}`}
    >
      <p className="flex items-start gap-gutter-sm text-body-sm">
        <Icono
          nombre={fallo ? 'error' : compatible ? 'check' : 'info'}
          className="mt-gutter-xs size-4 shrink-0"
        />
        <span>Sugerencia aplicada: {mensaje}</span>
      </p>

      {veredicto.tipo === 'pendiente' ? (
        <p className="text-body-sm">Revalidando la compatibilidad con la API…</p>
      ) : veredicto.tipo === 'error' ? (
        <p className="text-body-sm">
          No se pudo revalidar la compatibilidad. La sugerencia se aplicó, pero la API no
          confirmó el resultado. Reintenta o deshaz el cambio.
        </p>
      ) : (
        <p className="text-body-sm">
          Compatibilidad revalidada: {etiquetaEstado(veredicto.compatibilidad)}.{' '}
          {compatible
            ? 'La configuración sigue siendo compatible.'
            : 'Deshaz el cambio si la configuración no te sirve.'}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-gutter-sm">
        {veredicto.tipo === 'error' && alReintentar !== undefined ? (
          <button type="button" className={claseBotonSecundario} onClick={alReintentar}>
            Reintentar
          </button>
        ) : null}
        {puedeDeshacer ? (
          <button type="button" className={claseBotonSecundario} onClick={alDeshacer}>
            Deshacer cambio
          </button>
        ) : null}
      </div>
    </div>
  )
}
