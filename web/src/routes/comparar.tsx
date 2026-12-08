import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useComparacionValor, useConfiguraciones } from '../api/queries'
import type { components } from '../api/schema'
import { PanelError } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import { SugerenciasValor, TablaComparativa } from '../components/value-comparison'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseTarjeta,
} from '../components/ui'
import { etiquetaEstado } from '../lib/compatibilidad'
import {
  aplicarSugerencia,
  construirSolicitudValor,
  type Suggestion,
  type ValueConfigurationInput,
} from '../lib/costo-beneficio'
import {
  agregarJuego,
  CALIDADES,
  quitarJuego,
  RESOLUCIONES,
} from '../lib/fps'

const MAXIMO = 3

function parsearJuego(valor: unknown): string | undefined {
  if (typeof valor !== 'string') {
    return undefined
  }
  const juego = valor.trim()
  return juego === '' ? undefined : juego
}

function parsearIds(valor: unknown): string | undefined {
  if (typeof valor !== 'string') {
    return undefined
  }
  const ids = valor
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '')
  const unicos = Array.from(new Set(ids)).slice(0, MAXIMO)
  return unicos.length === 0 ? undefined : unicos.join(',')
}

export const Route = createFileRoute('/comparar')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { ids?: string; juego?: string } => ({
    ids: parsearIds(search['ids']),
    juego: parsearJuego(search['juego']),
  }),
  component: Comparar,
})

interface SugerenciaAplicada {
  indice: number
  mensaje: string
}

function Comparar() {
  const busqueda = Route.useSearch()
  const navegar = Route.useNavigate()

  const ids = useMemo(
    () =>
      (busqueda.ids ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id !== ''),
    [busqueda.ids],
  )

  const consultas = useConfiguraciones(ids)
  const guardadas = consultas.flatMap((consulta) =>
    consulta.data === undefined ? [] : [consulta.data],
  )
  const cargandoGuardadas = ids.length > 0 && guardadas.length < ids.length
  const errorGuardadas = consultas.find((consulta) => consulta.isError)

  const firmaBase = guardadas
    .map(
      (configuracion) =>
        `${configuracion.public_id}:${configuracion.components
          .map((pieza) => `${pieza.category}-${pieza.component.id}-${pieza.quantity}`)
          .join('|')}`,
    )
    .join('||')

  const [copias, setCopias] = useState<ValueConfigurationInput[]>([])
  const [anterior, setAnterior] = useState<ValueConfigurationInput[] | null>(null)
  const [aplicada, setAplicada] = useState<SugerenciaAplicada | null>(null)
  const [juegos, setJuegos] = useState<string[]>(() =>
    busqueda.juego === undefined ? [] : [busqueda.juego],
  )
  const [textoJuego, setTextoJuego] = useState('')
  const [resolucion, setResolucion] = useState<string>('1080p')
  const [calidad, setCalidad] = useState<string>('high')

  useEffect(() => {
    setCopias(
      guardadas.map((configuracion, indice) => ({
        label: `Configuración ${indice + 1}`,
        components: configuracion.components.map((pieza) => ({
          category: pieza.category,
          component_id: pieza.component.id,
          quantity: pieza.quantity,
        })),
      })),
    )
    setAnterior(null)
    setAplicada(null)
    // `firmaBase` resume las configuraciones cargadas; cambia al cambiar los ids.
  }, [firmaBase])

  const solicitud = useMemo(
    () =>
      construirSolicitudValor({
        configuraciones: copias,
        juegos,
        resolucion,
        calidad,
      }),
    [copias, juegos, resolucion, calidad],
  )
  const habilitado = copias.length > 0 && juegos.length > 0
  const consulta = useComparacionValor(solicitud, habilitado)

  function agregar(evento: FormEvent) {
    evento.preventDefault()
    setJuegos((actuales) => agregarJuego(actuales, textoJuego))
    setTextoJuego('')
  }

  function aplicar(indice: number, sugerencia: Suggestion) {
    setAnterior(copias)
    setCopias((actuales) =>
      actuales.map((configuracion, posicion) =>
        posicion === indice
          ? {
              ...configuracion,
              components: aplicarSugerencia(configuracion.components ?? [], sugerencia),
            }
          : configuracion,
      ),
    )
    setAplicada({ indice, mensaje: sugerencia.message })
  }

  function deshacer() {
    if (anterior === null) {
      return
    }
    setCopias(anterior)
    setAnterior(null)
    setAplicada(null)
  }

  const estadoRevalidado =
    aplicada === null ? undefined : consulta.data?.configurations[aplicada.indice]?.compatibility
  const revalidacionEnCurso = aplicada !== null && consulta.isFetching

  return (
    <div>
      <PageHeader
        eyebrow="Comparar"
        titulo="Costo-beneficio lado a lado"
        descripcion="Compara hasta tres configuraciones guardadas por precio total, precio por FPS y por punto de rendimiento. Las relaciones y la compatibilidad las calcula la API."
        acciones={
          <Link to="/armador" className={claseBotonPrimario}>
            Crear configuración
            <Icono nombre="arrowRight" className="size-4" />
          </Link>
        }
      />

      {ids.length === 0 ? (
        <EstadoVacioComparacion />
      ) : errorGuardadas !== undefined ? (
        <PanelError
          error={errorGuardadas.error}
          alReintentar={() => {
            for (const pendiente of consultas) {
              void pendiente.refetch()
            }
          }}
        />
      ) : cargandoGuardadas ? (
        <EstadoCarga mensaje="Cargando configuraciones…" />
      ) : (
        <div className="flex flex-col gap-gutter-lg">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <p className="text-body-sm text-on-surface-variant">
              Comparando {ids.length} de {MAXIMO} configuraciones. Los cambios de sugerencias se
              aplican solo a esta vista.
            </p>
            <button
              type="button"
              className={claseBotonSecundario}
              onClick={() => void navegar({ search: {} })}
            >
              Vaciar comparación
            </button>
          </div>

          <section className={claseTarjeta} aria-labelledby="opciones-comparacion">
            <h2 id="opciones-comparacion" className="text-title-md text-on-surface">
              Juego, resolución y calidad
            </h2>
            <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
              El precio por FPS usa el FPS central estimado de cada juego. Agrega al menos un
              juego para calcularlo.
            </p>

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

            {juegos.length > 0 ? (
              <ul aria-label="Juegos elegidos" className="mt-gutter-sm flex flex-wrap gap-gutter-xs">
                {juegos.map((juego) => (
                  <li
                    key={juego}
                    className="inline-flex min-h-11 items-center gap-gutter-xs rounded-full bg-surface-container px-gutter-sm text-label-lg text-on-surface"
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
            ) : null}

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

          {aplicada !== null ? (
            <PanelRevalidacion
              aplicada={aplicada}
              revalidando={revalidacionEnCurso}
              estado={estadoRevalidado}
              puedeDeshacer={anterior !== null}
              alDeshacer={deshacer}
            />
          ) : null}

          {!habilitado ? (
            <div className="flex flex-col items-start gap-gutter-sm rounded-xl border border-dashed border-outline bg-surface-container-low p-gutter-lg">
              <Icono nombre="info" className="size-6 text-on-surface-variant" />
              <p className="text-title-md text-on-surface">
                Agrega un juego para ver el precio por FPS
              </p>
              <p className="text-body-sm text-on-surface-variant">
                La API necesita un juego, una resolución y una calidad para estimar los FPS y
                calcular cuánto cuesta cada FPS.
              </p>
            </div>
          ) : consulta.isError ? (
            <PanelError
              error={consulta.error}
              alReintentar={() => void consulta.refetch()}
            />
          ) : consulta.isPending ? (
            <EstadoCarga mensaje="Calculando costo-beneficio…" />
          ) : consulta.data === undefined ? (
            <EstadoCarga mensaje="Calculando costo-beneficio…" />
          ) : (
            <div className="flex flex-col gap-gutter-lg">
              <section aria-labelledby="tabla-comparativa" className="flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-end justify-between gap-gutter-sm">
                  <h2 id="tabla-comparativa" className="text-headline-md text-on-surface">
                    Comparación
                  </h2>
                  {consulta.isFetching ? (
                    <p role="status" className="text-body-sm text-on-surface-variant">
                      Actualizando…
                    </p>
                  ) : null}
                </div>
                <TablaComparativa
                  informe={consulta.data}
                  etiquetas={consulta.data.configurations.map(
                    (_reporte, indice) => `Configuración ${indice + 1}`,
                  )}
                />
              </section>

              <SugerenciasValor
                informe={consulta.data}
                etiquetas={consulta.data.configurations.map(
                  (_reporte, indice) => `Configuración ${indice + 1}`,
                )}
                alAplicar={aplicar}
                aplicando={consulta.isFetching}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-gutter-sm">
            {ids.map((id, indice) => (
              <button
                key={id}
                type="button"
                className={claseBotonSecundario}
                onClick={() =>
                  void navegar({
                    search: { ids: ids.filter((otro) => otro !== id).join(',') || undefined },
                  })
                }
              >
                Quitar configuración {indice + 1}
              </button>
            ))}
            <Link to="/armador" className={claseBotonSecundario}>
              Agregar otra configuración
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

function EstadoVacioComparacion() {
  return (
    <div className="flex flex-col items-start gap-gutter-sm rounded-xl border border-dashed border-outline bg-surface-container-low p-gutter-lg">
      <Icono nombre="info" className="size-6 text-on-surface-variant" />
      <p className="text-title-md text-on-surface">Aún no hay configuraciones para comparar</p>
      <p className="text-body-sm text-on-surface-variant">
        Guarda una configuración desde el armador y abre su enlace para agregarla aquí. También
        puedes pegar enlaces con el parámetro ids, separados por comas (máximo tres).
      </p>
      <Link to="/armador" className={claseBotonSecundario}>
        Ir al armador
      </Link>
    </div>
  )
}

function EstadoCarga({ mensaje }: { mensaje: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-gutter-sm rounded-xl border border-outline-variant bg-surface-container-low p-gutter-xl text-body-sm text-on-surface-variant"
    >
      <span
        aria-hidden="true"
        className="size-5 animate-spin rounded-full border-2 border-outline-variant border-t-primary"
      />
      <span>{mensaje}</span>
    </div>
  )
}

function PanelRevalidacion({
  aplicada,
  revalidando,
  estado,
  puedeDeshacer,
  alDeshacer,
}: {
  aplicada: SugerenciaAplicada
  revalidando: boolean
  estado: components['schemas']['OverallStatus'] | undefined
  puedeDeshacer: boolean
  alDeshacer: () => void
}) {
  const confirmada = estado === 'compatible' || estado === 'compatible_con_advertencias'
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col gap-gutter-sm rounded-xl border p-gutter-md ${
        revalidando || estado === undefined
          ? 'border-outline-variant bg-surface-container-low'
          : confirmada
            ? 'border-success bg-success-container text-on-success-container'
            : 'border-warning bg-warning-container text-on-warning-container'
      }`}
    >
      <p className="flex items-start gap-gutter-sm text-body-sm">
        <Icono nombre={confirmada ? 'check' : 'info'} className="mt-gutter-xs size-4 shrink-0" />
        <span>Sugerencia aplicada: {aplicada.mensaje}</span>
      </p>
      <p className="text-body-sm">
        {revalidando
          ? 'Revalidando la compatibilidad con la API…'
          : estado === undefined
            ? 'Preparando la revalidación…'
            : confirmada
              ? `Compatibilidad revalidada: ${etiquetaEstado(estado)}. La configuración sigue siendo compatible.`
              : `Atención: la compatibilidad revalidada es ${etiquetaEstado(estado)}. Deshaz el cambio si la configuración no te sirve.`}
      </p>
      {puedeDeshacer ? (
        <button type="button" className={claseBotonSecundario} onClick={alDeshacer}>
          Deshacer cambio
        </button>
      ) : null}
    </div>
  )
}
