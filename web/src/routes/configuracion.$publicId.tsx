import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useCompatibilidadGuardada, useConfiguracion } from '../api/queries'
import { ResumenConfiguracion } from '../components/config-summary'
import { InformeCompatibilidad } from '../components/compatibility-report'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseInsignia,
  claseTarjeta,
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
      <PageHeader
        eyebrow="Configuración compartida"
        titulo="Configuración guardada"
        descripcion="Esta configuración es pública y de solo lectura. Comparte el enlace para que otras personas la vean."
        acciones={
          <>
            <Link to="/reporte/$publicId" params={{ publicId }} className={claseBotonPrimario}>
              <Icono nombre="chart" className="size-4" />
              Generar reporte
            </Link>
            <button type="button" className={claseBotonSecundario} onClick={copiarEnlace}>
              <Icono nombre="link" className="size-4" />
              {copia === 'copiado' ? 'Enlace copiado' : 'Copiar enlace'}
            </button>
          </>
        }
      />

      {copia === 'fallo' ? (
        <p role="status" className="mb-gutter-md text-body-sm text-warning">
          No se pudo copiar el enlace. Puedes copiarlo desde la barra del navegador.
        </p>
      ) : null}

      <Consulta consulta={consulta} mensajeCarga="Cargando configuración…">
        {(configuracion) => (
          <div className="flex flex-col gap-gutter-xl">
            <ResumenConfiguracion resumen={configuracion.summary} />

            <section aria-labelledby="compatibilidad">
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
              <h2 id="piezas" className="mb-gutter-md text-headline-md text-on-surface">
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
                <ul className="grid gap-gutter-md sm:grid-cols-2">
                  {configuracion.components.map((pieza, indice) => (
                    <li
                      key={`${pieza.category}-${pieza.component.id}-${indice}`}
                      className={`${claseTarjeta} flex flex-col gap-gutter-xs`}
                    >
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <span
                          className={`${claseInsignia} bg-surface-container text-on-surface-variant`}
                        >
                          {nombreCategoria(pieza.category)}
                        </span>
                        <span className="text-label-lg text-on-surface tabular-nums">
                          x{pieza.quantity}
                        </span>
                      </div>
                      <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                        {pieza.component.brand}
                      </p>
                      <p className="text-title-md text-on-surface">{pieza.component.name}</p>
                      {pieza.modules !== null && pieza.modules !== undefined ? (
                        <p className="text-body-sm text-on-surface-variant">
                          {pieza.modules} módulos de memoria
                        </p>
                      ) : null}
                      <p className="mt-auto pt-gutter-sm text-body-md text-on-surface tabular-nums">
                        {formatearPrecio(pieza.component.reference_price)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-body-sm text-on-surface-variant">
              Enlace público: <span className="text-on-surface">{configuracion.public_id}</span>
            </p>
          </div>
        )}
      </Consulta>
    </div>
  )
}
