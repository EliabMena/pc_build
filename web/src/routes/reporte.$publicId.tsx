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
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseTarjeta,
  claseInsignia,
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
      <div className="print:hidden">
        <PageHeader
          eyebrow="Reporte"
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

        <section className={claseTarjeta} aria-labelledby="ajustes-reporte">
          <h2 id="ajustes-reporte" className="text-title-md text-on-surface">
            Ajustes del reporte
          </h2>

          <form onSubmit={agregar} className="mt-gutter-sm flex flex-col gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs text-body-sm text-on-surface">
              Juego
              <div className="flex gap-gutter-xs">
                <input
                  value={textoJuego}
                  onChange={(evento) => setTextoJuego(evento.target.value)}
                  placeholder="Juego del catálogo"
                  className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface"
                />
                <button
                  type="submit"
                  className={claseBotonSecundario}
                  disabled={textoJuego.trim() === ''}
                >
                  Agregar
                </button>
              </div>
            </label>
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
                  className={`${claseInsignia} bg-surface-container text-on-surface`}
                >
                  {juego}
                  <button
                    type="button"
                    aria-label={`Quitar ${juego}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    onClick={() => setJuegos((actuales) => quitarJuego(actuales, juego))}
                  >
                    <Icono nombre="close" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-gutter-md grid gap-gutter-sm sm:grid-cols-2">
            <label className="flex flex-col gap-gutter-xs text-body-sm text-on-surface">
              Resolución
              <select
                value={resolucion}
                onChange={(evento) => setResolucion(evento.target.value)}
                className="min-h-11 rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface"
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
                className="min-h-11 rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface"
              >
                {CALIDADES.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      </div>

      {juegos.length === 0 ? (
        <EstadoVacio
          titulo="Falta elegir un juego"
          detalle="El reporte incluye los FPS estimados, así que la API necesita al menos un juego, una resolución y una calidad."
        />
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
