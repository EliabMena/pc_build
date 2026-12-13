import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useCompatibilidadGuardada, useConfiguracion } from '../api/queries'
import { ResumenConfiguracion } from '../components/config-summary'
import { InformeCompatibilidad } from '../components/compatibility-report'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import {
  claseBotonPrimario,
  claseBotonSecundario,
} from '../components/ui'
import { nombreCategoria } from '../lib/categories'
import { formatearPrecio } from '../lib/format'

export const Route = createFileRoute('/configuracion/$publicId')({
  component: ConfiguracionCompartida,
})

type EstadoCopia = 'inicial' | 'copiado' | 'fallo'

function ConfiguracionCompartida() {
  const { publicId } = Route.useParams()
  const consulta = useConfiguracion(publicId)
  const compatibilidad = useCompatibilidadGuardada(publicId)
  const [copia, setCopia] = useState<EstadoCopia>('inicial')

  const copiarEnlace = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopia('copiado')
    } catch {
      setCopia('fallo')
    }
  }

  return (
    <div>
      <header className="mb-gutter-xl flex flex-col gap-gutter-lg border-b border-outline-variant pb-gutter-lg lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-headline-lg text-on-surface">Configuración guardada</h1>
          <p className="mt-gutter-sm max-w-prose text-body-md text-on-surface-variant">
            Esta configuración es pública y de solo lectura. Comparte el enlace para que otras personas la vean.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-gutter-sm">
            <Link to="/reporte/$publicId" params={{ publicId }} className={claseBotonPrimario}>
              <Icono nombre="chart" className="size-4" />
              Generar reporte
            </Link>
            <button type="button" className={claseBotonSecundario} onClick={copiarEnlace}>
              <Icono nombre="link" className="size-4" />
              {copia === 'copiado' ? 'Enlace copiado' : 'Copiar enlace'}
            </button>
        </div>
      </header>
      <span role="status" className="sr-only">{copia === 'copiado' ? 'Enlace copiado' : ''}</span>

      {copia === 'fallo' ? (
        <p role="status" className="mb-gutter-md text-body-sm text-warning">
          No se pudo copiar el enlace. Puedes copiarlo desde la barra del navegador.
        </p>
      ) : null}

      <Consulta consulta={consulta} mensajeCarga="Cargando configuración…">
        {(configuracion) => (
          <div className="grid border border-outline-variant bg-surface-container-lowest lg:grid-cols-[minmax(14rem,1fr)_minmax(0,3fr)]">
            <aside aria-label="Resumen de la configuración" className="min-w-0 border-b border-outline-variant lg:border-r lg:border-b-0">
              <ResumenConfiguracion resumen={configuracion.summary} columnas={1} reticula />
              <dl className="border-t border-outline-variant p-gutter-lg">
                <dt className="text-label-sm uppercase tracking-widest text-on-surface-variant">Enlace público</dt>
                <dd className="mt-gutter-sm break-all font-mono text-body-sm text-on-surface">{configuracion.public_id}</dd>
              </dl>
            </aside>
            <div className="min-w-0">

            <section aria-labelledby="compatibilidad" className="border-b border-outline-variant p-gutter-md sm:p-gutter-lg [&_div]:rounded-none [&_span]:rounded-none [&_li]:rounded-none">
              <h2 id="compatibilidad" className="mb-gutter-md text-headline-md text-on-surface">
                Compatibilidad
              </h2>
              <InformeCompatibilidad
                informe={compatibilidad.data ?? null}
                piezasCount={configuracion.components.length}
                estado={
                  compatibilidad.isPending
                    ? 'cargando'
                    : compatibilidad.isError
                      ? 'error'
                      : undefined
                }
                alReintentar={() => void compatibilidad.refetch()}
              />
            </section>

            <section aria-labelledby="piezas">
              <h2 id="piezas" className="border-b border-outline-variant p-gutter-md text-headline-md text-on-surface sm:p-gutter-lg">
                Piezas
              </h2>
              {configuracion.components.length === 0 ? (
                <EstadoVacio
                  titulo="Esta configuración no tiene piezas"
                  detalle="Se guardó sin piezas. Abre el armador para crear una nueva configuración."
                  accion={
                    <Link to="/armador" className={claseBotonPrimario}>
                      Ir al armador
                    </Link>
                  }
                />
              ) : (
                <ul className="grid sm:grid-cols-2">
                  {configuracion.components.map((pieza, indice) => (
                    <li
                      key={`${pieza.category}-${pieza.component.id}-${indice}`}
                      className="flex min-w-0 flex-col gap-gutter-sm border-b border-outline-variant p-gutter-md last:border-b-0 sm:p-gutter-lg sm:odd:border-r sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
                    >
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <span
                          className="text-label-sm uppercase tracking-widest text-on-surface-variant"
                        >
                          {nombreCategoria(pieza.category)}
                        </span>
                        <span className="font-mono text-label-lg text-on-surface tabular-nums">
                          x{pieza.quantity}
                        </span>
                      </div>
                      <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                        {pieza.component.brand}
                      </p>
                      <p className="break-words text-title-md text-on-surface">{pieza.component.name}</p>
                      {pieza.modules !== null && pieza.modules !== undefined ? (
                        <p className="text-body-sm text-on-surface-variant">
                          {pieza.modules} módulos de memoria
                        </p>
                      ) : null}
                      <p className="mt-auto pt-gutter-sm font-mono text-body-md text-on-surface tabular-nums">
                        {formatearPrecio(pieza.component.reference_price)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            </div>
          </div>
        )}
      </Consulta>
    </div>
  )
}
