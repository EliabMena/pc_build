/**
 * Selector de piezas en modal (spec ui-review).
 *
 * Reutiliza el catálogo y sus estados de carga, vacío y error sin salir del
 * armador. La búsqueda y la paginación consultan la API; el diálogo atrapa el
 * foco, cierra con Escape o con el fondo y devuelve el foco al control que lo
 * abrió. No calcula compatibilidad ni FPS.
 */
import { useDeferredValue, useEffect, useId, useRef, useState } from 'react'
import { useCatalogo } from '../api/queries'
import type { FiltrosCatalogo } from '../api/requests'
import type { components } from '../api/schema'
import { Consulta, EstadoVacio } from './data-state'
import { Icono } from './icon'
import { IndicadorCompletitud } from './indicador-completitud'
import {
  claseBotonSecundario,
  claseInsignia,
} from './ui'
import { nombreCategoria, type Categoria } from '../lib/categories'
import { siguienteIndiceFoco } from '../lib/foco-modal'
import { formatearEntero, formatearPrecio } from '../lib/format'
import { especificacionesClave } from '../lib/key-specs'

type ComponentSummary = components['schemas']['ComponentSummary']

/** Piezas por página dentro del selector. */
export const TAMANO_PAGINA_SELECTOR = 8

/** Filtros del listado que usa el selector para una categoría. */
export function filtrosSelector(
  categoria: Categoria,
  busqueda: string,
  pagina: number,
): FiltrosCatalogo {
  const texto = busqueda.trim()
  return {
    category: categoria,
    q: texto === '' ? undefined : texto,
    sort: 'name',
    order: 'asc',
    page: pagina,
    page_size: TAMANO_PAGINA_SELECTOR,
  }
}

const SELECTOR_ENFOCABLES =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function obtenerEnfocables(contenedor: HTMLElement | null): HTMLElement[] {
  if (contenedor === null) {
    return []
  }
  return Array.from(contenedor.querySelectorAll<HTMLElement>(SELECTOR_ENFOCABLES))
}

export interface SelectorPiezaProps {
  categoria: Categoria
  /** Pieza que se reemplaza; sin ella, el selector agrega una nueva. */
  piezaActualId?: number
  alCerrar: () => void
  alElegir: (pieza: ComponentSummary) => void
}

/** Diálogo modal para buscar y elegir una pieza de una categoría. */
export function SelectorPieza({
  categoria,
  piezaActualId,
  alCerrar,
  alElegir,
}: SelectorPiezaProps) {
  const tituloId = useId()
  const descripcionId = useId()
  const buscadorId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const buscador = useRef<HTMLInputElement>(null)
  const cerrarRef = useRef(alCerrar)
  const [busqueda, setBusqueda] = useState('')
  const texto = useDeferredValue(busqueda)
  const [pagina, setPagina] = useState(1)

  cerrarRef.current = alCerrar

  const nombre = nombreCategoria(categoria).toLowerCase()
  const consulta = useCatalogo(filtrosSelector(categoria, texto, pagina))

  useEffect(() => {
    const anterior =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const desborde = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const cuadro = window.requestAnimationFrame(() => {
      buscador.current?.focus({ preventScroll: true })
    })

    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        evento.preventDefault()
        cerrarRef.current()
        return
      }
      if (evento.key !== 'Tab') {
        return
      }
      const enfocables = obtenerEnfocables(panel.current)
      if (enfocables.length === 0) {
        evento.preventDefault()
        return
      }
      const actual = enfocables.indexOf(document.activeElement as HTMLElement)
      const destino = siguienteIndiceFoco(actual, enfocables.length, evento.shiftKey)
      const elemento = enfocables[destino]
      if (elemento !== undefined) {
        evento.preventDefault()
        elemento.focus()
      }
    }

    document.addEventListener('keydown', alTeclear)
    return () => {
      window.cancelAnimationFrame(cuadro)
      document.removeEventListener('keydown', alTeclear)
      document.body.style.overflow = desborde
      anterior?.focus({ preventScroll: true })
    }
  }, [])

  const cambiando = piezaActualId !== undefined

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-inverse-surface/60 p-gutter-sm sm:items-center"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) {
          alCerrar()
        }
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descripcionId}
        className="flex max-h-full w-full max-w-5xl animate-surface-in flex-col overflow-hidden border border-outline bg-surface"
      >
        <div className="flex items-start justify-between gap-gutter-sm border-b-2 border-outline p-gutter-md">
          <h2 id={tituloId} className="text-title-md text-on-surface">
            {cambiando ? 'Cambiar' : 'Elegir'} {nombre}
          </h2>
          <button
            type="button"
            className={claseBotonSecundario}
            onClick={alCerrar}
            aria-label="Cerrar el selector"
          >
            <Icono nombre="close" className="size-4" />
            Cerrar
          </button>
        </div>

        <div className="border-b border-outline-variant p-gutter-md">
          <label htmlFor={buscadorId} className="mb-gutter-xs block text-label-lg text-on-surface">
            Buscar {nombre}
          </label>
          <div className="relative">
            <Icono
              nombre="search"
              className="pointer-events-none absolute top-1/2 left-gutter-sm size-5 -translate-y-1/2 text-on-surface-variant"
            />
            <input
              ref={buscador}
              id={buscadorId}
              type="search"
              value={busqueda}
              onChange={(evento) => {
                setBusqueda(evento.target.value)
                setPagina(1)
              }}
              placeholder={`Nombre o marca del ${nombre}`}
              className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest pr-gutter-sm pl-gutter-xl text-body-md text-on-surface placeholder:text-on-surface-variant"
            />
          </div>
          <p
            id={descripcionId}
            className="mt-gutter-sm text-body-sm text-on-surface-variant"
          >
            {cambiando
              ? 'Se reemplaza solo esta pieza.'
              : 'Datos y precios vienen del dataset.'}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-gutter-md">
          <Consulta consulta={consulta} mensajeCarga={`Buscando ${nombre}…`}>
            {(resultado) => {
              if (resultado.items.length === 0) {
                return (
                  <EstadoVacio
                    titulo="No encontramos piezas"
                    detalle={
                      texto.trim() === ''
                        ? 'Esta categoría todavía no tiene piezas cargadas.'
                        : `Ninguna pieza de ${nombre} coincide con “${texto.trim()}”. Prueba con otro nombre o marca.`
                    }
                  />
                )
              }

              const totalPaginas = Math.max(
                1,
                Math.ceil(resultado.total / Math.max(1, resultado.page_size)),
              )

              return (
                <div className="flex flex-col gap-gutter-sm">
                  <p role="status" className="text-body-sm text-on-surface-variant">
                    {formatearEntero(resultado.total)}{' '}
                    {resultado.total === 1 ? 'pieza' : 'piezas'} · página{' '}
                    {formatearEntero(resultado.page)} de {formatearEntero(totalPaginas)}
                  </p>
                  <div role="region" aria-label="Piezas disponibles, desplazamiento horizontal" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-primary">
                  <table aria-label="Piezas disponibles" className="w-full min-w-2xl border-collapse text-body-sm">
                    <thead className="border-b-2 border-outline bg-surface-container-low text-left text-label-sm uppercase">
                      <tr>
                        <th scope="col" className="p-gutter-sm">Pieza</th>
                        <th scope="col" className="p-gutter-sm">Especificaciones</th>
                        <th scope="col" className="p-gutter-sm text-right">Precio · USD</th>
                        <th scope="col" className="p-gutter-sm"><span className="sr-only">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                    {resultado.items.map((pieza) => {
                      const actual = pieza.id === piezaActualId
                      const especificaciones = especificacionesClave(pieza.key_specs)
                      const precio =
                        typeof pieza.reference_price === 'number' &&
                        Number.isFinite(pieza.reference_price)
                          ? formatearPrecio(pieza.reference_price)
                          : null

                      return (
                        <tr
                          key={pieza.id}
                          data-pieza-id={pieza.id}
                          data-activa={actual}
                          className="fila-catalogo border-b border-outline-variant text-on-surface"
                        >
                          <th scope="row" className="p-gutter-sm text-left font-normal">
                            <div className="flex min-w-0 flex-wrap items-center gap-gutter-xs">
                              <span className="truncate text-label-sm text-on-surface-variant">
                                {pieza.brand}
                              </span>
                              {actual ? (
                                <span
                                  className={`${claseInsignia} shrink-0 border-current`}
                                >
                                  Pieza actual
                                </span>
                              ) : null}
                            </div>
                            <p
                              className="mt-gutter-xs text-title-md text-on-surface"
                              title={pieza.name}
                            >
                              {pieza.name}
                            </p>
                            {pieza.completeness ? (
                              <div className="mt-gutter-xs text-on-surface-variant">
                                <IndicadorCompletitud completeness={pieza.completeness} />
                              </div>
                            ) : null}
                          </th>
                          <td className="p-gutter-sm">
                            {especificaciones.length > 0 ? (
                              <ul
                                aria-label="Especificaciones clave"
                                className="flex flex-col gap-gutter-xs"
                              >
                                {especificaciones.map((especificacion) => (
                                  <li
                                    key={especificacion.campo}
                                    aria-label={`${especificacion.etiqueta} ${especificacion.valor}`}
                                    className="text-body-sm text-on-surface-variant"
                                  >
                                    <span>{especificacion.etiqueta}</span>{' '}
                                    <span className="font-mono text-on-surface tabular-nums">
                                      {especificacion.valor}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : <span className="text-on-surface-variant">Sin especificaciones clave</span>}
                          </td>
                          <td className="whitespace-nowrap p-gutter-sm text-right">
                            {/* La revisión de UI pidió «Precio N/D» en este modal;
                                el resto de la app conserva «Sin precio». */}
                            {precio === null ? (
                              <span
                                className="font-mono text-body-sm text-on-surface-variant"
                              >
                                Precio N/D
                              </span>
                            ) : (
                              <span className="font-mono text-mono-md text-on-surface tabular-nums">
                                {precio}
                              </span>
                            )}
                          </td>
                          <td className="p-gutter-sm text-right">
                            <button
                              type="button"
                              disabled={actual}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center border border-current px-gutter-sm text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50"
                              onClick={() => alElegir(pieza)}
                            >
                              <span className="inline-flex items-center justify-center gap-gutter-xs whitespace-nowrap text-label-sm">
                                <Icono nombre={actual ? 'check' : 'box'} className="size-4" />
                                {actual ? 'Ya está elegida' : cambiando ? 'Cambiar' : 'Elegir'}
                              </span>
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                    </tbody>
                  </table>
                  </div>

                  {totalPaginas > 1 ? (
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-t border-outline-variant pt-gutter-sm">
                      <button
                        type="button"
                        disabled={resultado.page <= 1 || consulta.isFetching}
                        className={claseBotonSecundario}
                        onClick={() => setPagina(Math.max(1, resultado.page - 1))}
                      >
                        <Icono nombre="chevronLeft" className="size-4" />
                        Anterior
                      </button>
                      <button
                        type="button"
                        disabled={resultado.page >= totalPaginas || consulta.isFetching}
                        className={claseBotonSecundario}
                        onClick={() => setPagina(resultado.page + 1)}
                      >
                        Siguiente
                        <Icono nombre="chevronRight" className="size-4" />
                      </button>
                    </div>
                  ) : null}
                </div>
              )
            }}
          </Consulta>
        </div>
      </div>
    </div>
  )
}
