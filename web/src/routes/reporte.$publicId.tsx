/**
 * Reporte exportable de una configuración (spec 3.7).
 *
 * La pantalla arma la petición con el enlace público, los juegos, la
 * resolución y la calidad; el documento completo lo genera la API. El botón de
 * impresión usa el mismo contenido que se ve en pantalla.
 */
import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo, useState, type FormEvent } from 'react'
import { useReporteConfiguracion } from '../api/queries'
import type { components } from '../api/schema'
import { ReporteConfiguracion } from '../components/config-report'
import { Consulta } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import {
  claseBotonPrimario,
  claseBotonSecundario,
} from '../components/ui'
import { CALIDADES, RESOLUCIONES, agregarJuego, quitarJuego } from '../lib/fps'

type ReportRequest = components['schemas']['ReportRequest']

export const Route = createFileRoute('/reporte/$publicId')({
  component: ReporteConfiguracionRuta,
})

function ReporteConfiguracionRuta() {
  const { publicId } = Route.useParams()
  const [juegos, setJuegos] = useState<string[]>([])
  const [textoJuego, setTextoJuego] = useState('')
  const [resolucion, setResolucion] = useState('1080p')
  const [calidad, setCalidad] = useState('high')

  const solicitud = useMemo<ReportRequest>(
    () => ({
      public_id: publicId,
      games: juegos,
      resolution: resolucion,
      quality: calidad,
    }),
    [publicId, juegos, resolucion, calidad],
  )

  const consulta = useReporteConfiguracion(solicitud, juegos.length > 0)

  function agregar(evento: FormEvent) {
    evento.preventDefault()
    setJuegos((actuales) => agregarJuego(actuales, textoJuego))
    setTextoJuego('')
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      <div className="flex flex-col gap-gutter-lg print:hidden">
        <PageHeader
          titulo="Generar reporte"
          descripcion="Elige los juegos, la resolución y la calidad. La API genera el documento con piezas, costo, consumo, compatibilidad y FPS estimados; puedes imprimirlo o guardarlo como PDF."
          acciones={
            <>
              <Link
                to="/configuracion/$publicId"
                params={{ publicId }}
                className={claseBotonSecundario}
              >
                <Icono nombre="chevronLeft" className="size-4" />
                Volver a la configuración
              </Link>
              <button
                type="button"
                className={claseBotonPrimario}
                onClick={() => window.print()}
                disabled={consulta.data === undefined}
              >
                <Icono nombre="chart" className="size-4" />
                Imprimir o guardar PDF
              </button>
            </>
          }
        />

        <section className="grid border border-outline-variant bg-surface-container-lowest lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]" aria-labelledby="ajustes-reporte">
          <h2 id="ajustes-reporte" className="border-b border-outline-variant bg-surface-container-low p-gutter-md text-title-md text-on-surface sm:p-gutter-lg lg:border-r lg:border-b-0">
            Ajustes del reporte
          </h2>

          <div className="min-w-0 p-gutter-md sm:p-gutter-lg">
          <form onSubmit={agregar} className="flex flex-col gap-gutter-sm">
            <label htmlFor="juego-reporte" className="text-body-sm text-on-surface">
              Juego
            </label>
              <div className="flex flex-col gap-gutter-xs sm:flex-row">
                <input
                  id="juego-reporte"
                  value={textoJuego}
                  onChange={(evento) => setTextoJuego(evento.target.value)}
                  placeholder="Juego del catálogo"
                  className="min-h-11 min-w-0 w-full border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface"
                />
                <button
                  type="submit"
                  className={claseBotonSecundario}
                  disabled={textoJuego.trim() === ''}
                >
                  Agregar
                </button>
              </div>
          </form>

          {juegos.length === 0 ? (
            <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
              Agrega al menos un juego para incluir los FPS estimados en el reporte.
            </p>
          ) : (
            <ul aria-label="Juegos elegidos" className="mt-gutter-sm flex flex-wrap gap-gutter-xs">
              {juegos.map((juego) => (
                <li
                  key={juego}
                   className="inline-flex max-w-full items-center gap-gutter-xs border border-outline-variant bg-surface-container pl-gutter-sm text-body-sm text-on-surface"
                >
                  <span className="break-words">{juego}</span>
                  <button
                    type="button"
                    aria-label={`Quitar ${juego}`}
                    className="inline-flex size-11 shrink-0 items-center justify-center text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    onClick={() => setJuegos((actuales) => quitarJuego(actuales, juego))}
                  >
                    <Icono nombre="close" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-gutter-md grid gap-gutter-md border-t border-outline-variant pt-gutter-md sm:grid-cols-2">
            <label className="flex flex-col gap-gutter-xs text-body-sm text-on-surface">
              Resolución
              <select
                value={resolucion}
                onChange={(evento) => setResolucion(evento.target.value)}
                 className="min-h-11 border border-outline-variant bg-surface-container-lowest px-gutter-sm font-mono text-body-md text-on-surface"
              >
                {RESOLUCIONES.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-gutter-xs text-body-sm text-on-surface">
              Calidad
              <select
                value={calidad}
                onChange={(evento) => setCalidad(evento.target.value)}
                 className="min-h-11 border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface"
              >
                {CALIDADES.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </label>
          </div>
          </div>
        </section>
      </div>

      {juegos.length === 0 ? (
        <section aria-labelledby="reporte-sin-juegos" className="grid border border-outline-variant bg-surface-container-lowest lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
          <h2 id="reporte-sin-juegos" className="border-b border-outline-variant bg-surface-container-low p-gutter-md text-title-md text-on-surface sm:p-gutter-lg lg:border-r lg:border-b-0">
            Falta elegir un juego
          </h2>
          <p className="max-w-prose p-gutter-md text-body-sm text-on-surface-variant sm:p-gutter-lg">
            El reporte incluye los FPS estimados, así que la API necesita al menos un juego, una resolución y una calidad.
          </p>
        </section>
      ) : (
        <div id="reporte-exportable">
          <Consulta consulta={consulta} mensajeCarga="Generando reporte…">
            {(informe) => <ReporteConfiguracion informe={informe} />}
          </Consulta>
        </div>
      )}
    </div>
  )
}
