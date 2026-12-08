import { Link, createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useConfiguraciones } from '../api/queries'
import { ResumenConfiguracion } from '../components/config-summary'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import { claseBotonPrimario, claseBotonSecundario, claseTarjeta } from '../components/ui'
import { nombreCategoria } from '../lib/categories'

const MAXIMO = 3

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
  validateSearch: (search: Record<string, unknown>): { ids?: string } => ({
    ids: parsearIds(search['ids']),
  }),
  component: Comparar,
})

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

  return (
    <div>
      <PageHeader
        eyebrow="Comparar"
        titulo="Hasta tres configuraciones lado a lado"
        descripcion="Revisa precio total y consumo estimado de configuraciones guardadas. Los datos los calcula la API a partir del catálogo."
        acciones={
          <Link to="/armador" className={claseBotonPrimario}>
            Crear configuración
            <Icono nombre="arrowRight" className="size-4" />
          </Link>
        }
      />

      {ids.length === 0 ? (
        <EstadoVacio
          titulo="Aún no hay configuraciones para comparar"
          detalle="Guarda una configuración y abre su enlace para agregarla aquí. También puedes pegar enlaces con el parámetro ids."
          accion={
            <Link to="/armador" className={claseBotonSecundario}>
              Ir al armador
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <p className="text-body-sm text-on-surface-variant">
              Comparando {ids.length} de {MAXIMO} configuraciones.
            </p>
            <button
              type="button"
              className={claseBotonSecundario}
              onClick={() => void navegar({ search: {} })}
            >
              Vaciar comparación
            </button>
          </div>

          <ul className="grid gap-gutter-md md:grid-cols-2 lg:grid-cols-3">
            {consultas.map((consulta, indice) => {
              const id = ids[indice] ?? ''
              return (
                <li key={id} className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                      Configuración {indice + 1}
                    </p>
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center rounded-full px-gutter-sm text-label-sm text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                      onClick={() =>
                        void navegar({
                          search: {
                            ids: ids.filter((otro) => otro !== id).join(',') || undefined,
                          },
                        })
                      }
                    >
                      Quitar
                    </button>
                  </div>

                  <Consulta consulta={consulta} mensajeCarga="Cargando configuración…">
                    {(configuracion) => (
                      <div className="flex flex-col gap-gutter-sm">
                        <ResumenConfiguracion resumen={configuracion.summary} />
                        <div className={`${claseTarjeta} flex flex-col gap-gutter-xs`}>
                          <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                            Piezas
                          </p>
                          {configuracion.components.length === 0 ? (
                            <p className="text-body-sm text-on-surface-variant">
                              Sin piezas guardadas.
                            </p>
                          ) : (
                            <ul className="flex flex-col gap-gutter-xs">
                              {configuracion.components.map((pieza, indicePieza) => (
                                <li
                                  key={`${pieza.category}-${pieza.component.id}-${indicePieza}`}
                                  className="flex items-start justify-between gap-gutter-sm text-body-sm"
                                >
                                  <span className="text-on-surface">{pieza.component.name}</span>
                                  <span className="shrink-0 text-on-surface-variant">
                                    {nombreCategoria(pieza.category)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </Consulta>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
