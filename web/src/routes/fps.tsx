import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSimulacionFps } from '../api/queries'
import { PanelFps } from '../components/fps-panel'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import { claseBotonPrimario, claseBotonSecundario, claseTarjeta } from '../components/ui'
import { nombreCategoria, type Categoria } from '../lib/categories'
import {
  CALIDADES,
  agregarJuego,
  lineasSimulacion,
  quitarJuego,
  RESOLUCIONES,
  textoPiezasFaltantes,
} from '../lib/fps'
import { leerPiezas, CLAVE_MI_CONFIGURACION, type PiezaElegida } from '../lib/mi-configuracion'
import type { components } from '../api/schema'

type SimulationRequest = components['schemas']['SimulationRequest']

export const Route = createFileRoute('/fps')({
  component: PanelFpsRuta,
})

function PanelFpsRuta() {
  const [piezas, setPiezas] = useState<PiezaElegida[]>([])
  const [listo, setListo] = useState(false)
  const [juegos, setJuegos] = useState<string[]>([])
  const [textoJuego, setTextoJuego] = useState('')
  const [resolucion, setResolucion] = useState<string>('1080p')
  const [calidad, setCalidad] = useState<string>('high')

  useEffect(() => {
    setPiezas(leerPiezas(window.localStorage))
    setListo(true)
    const sincronizar = (evento: StorageEvent) => {
      if (evento.key === CLAVE_MI_CONFIGURACION) {
        setPiezas(leerPiezas(window.localStorage))
      }
    }
    window.addEventListener('storage', sincronizar)
    return () => window.removeEventListener('storage', sincronizar)
  }, [])

  const solicitud = useMemo<SimulationRequest>(
    () => ({
      components: lineasSimulacion(piezas),
      games: juegos,
      resolution: resolucion,
      quality: calidad,
    }),
    [piezas, juegos, resolucion, calidad],
  )

  const consulta = useSimulacionFps(solicitud, listo && juegos.length > 0)
  const estado = consulta.isError
    ? 'error'
    : consulta.isFetching && consulta.data === undefined
      ? 'cargando'
      : undefined

  const cpu = piezas.find((pieza) => pieza.category === 'cpu')
  const gpu = piezas.find((pieza) => pieza.category === 'gpu')
  const faltantes: Categoria[] = []
  if (cpu === undefined) {
    faltantes.push('cpu')
  }
  if (gpu === undefined) {
    faltantes.push('gpu')
  }

  function agregar(evento: FormEvent) {
    evento.preventDefault()
    setJuegos((actuales) => agregarJuego(actuales, textoJuego))
    setTextoJuego('')
  }

  return (
    <div>
      <PageHeader
        eyebrow="Rendimiento"
        titulo="Panel de FPS"
        descripcion="Elige juegos, resolución y calidad. La API estima el rango de FPS de tu configuración en curso; el panel solo muestra su resultado."
        acciones={
          <Link to="/armador" className={claseBotonSecundario}>
            Revisar configuración
          </Link>
        }
      />

      <div className="grid items-start gap-gutter-lg lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-gutter-md">
          <section className={claseTarjeta} aria-labelledby="piezas-fps">
            <h2 id="piezas-fps" className="text-title-md text-on-surface">
              Configuración en curso
            </h2>
            <dl className="mt-gutter-sm flex flex-col gap-gutter-xs text-body-sm">
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <dt className="text-on-surface-variant">{nombreCategoria('cpu')}</dt>
                <dd className="text-right text-on-surface">{cpu?.name ?? 'Sin elegir'}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <dt className="text-on-surface-variant">{nombreCategoria('gpu')}</dt>
                <dd className="text-right text-on-surface">{gpu?.name ?? 'Sin elegir'}</dd>
              </div>
            </dl>
            {faltantes.length > 0 ? (
              <div className="mt-gutter-sm flex flex-col gap-gutter-xs border-t border-outline-variant pt-gutter-sm">
                <p className="flex flex-wrap items-center gap-gutter-xs text-body-sm text-warning">
                  <Icono nombre="warning" className="size-4 shrink-0" />
                  <span>Falta: {textoPiezasFaltantes(faltantes)}.</span>
                </p>
                <Link
                  to="/armador"
                  className="w-fit text-label-lg text-on-surface underline underline-offset-4"
                >
                  Completar en el armador
                </Link>
              </div>
            ) : (
              <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
                Solo la CPU y la GPU influyen en la estimación.
              </p>
            )}
          </section>

          <section className={claseTarjeta} aria-labelledby="opciones-fps">
            <h2 id="opciones-fps" className="text-title-md text-on-surface">
              Juegos y ajustes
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
                  <button type="submit" className={claseBotonSecundario} disabled={textoJuego.trim() === ''}>
                    Agregar
                  </button>
                </div>
              </label>
            </form>

            {juegos.length === 0 ? (
              <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
                Agrega uno o varios juegos para estimar sus FPS.
              </p>
            ) : (
              <ul aria-label="Juegos elegidos" className="mt-gutter-sm flex flex-wrap gap-gutter-xs">
                {juegos.map((juego) => (
                  <li
                    key={juego}
                    className="inline-flex min-h-11 items-center gap-gutter-xs rounded bg-surface-container px-gutter-sm text-label-lg text-on-surface"
                  >
                    {juego}
                    <button
                      type="button"
                      aria-label={`Quitar ${juego}`}
                      className="inline-flex size-11 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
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

            <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
              El panel se actualiza al cambiar juegos, resolución o calidad.
            </p>
          </section>

          <Link to="/catalogo" search={{ categoria: 'cpu' }} className={`${claseBotonPrimario} self-start`}>
            Elegir piezas
            <Icono nombre="arrowRight" className="size-4" />
          </Link>
        </div>

        <section aria-labelledby="resultados-fps" className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-end justify-between gap-gutter-sm">
            <h2 id="resultados-fps" className="text-headline-md text-on-surface">
              FPS estimados
            </h2>
            {juegos.length > 0 ? (
              <p className="text-label-sm text-on-surface-variant">
                {juegos.length === 1 ? '1 juego' : `${juegos.length} juegos`}
              </p>
            ) : null}
          </div>
          <PanelFps
            informe={consulta.data ?? null}
            estado={estado}
            onReintentar={() => {
              void consulta.refetch()
            }}
          />
        </section>
      </div>
    </div>
  )
}
