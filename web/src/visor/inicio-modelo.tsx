import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { components } from '../api/schema'
import { Icono } from '../components/icon'
import { Consulta } from '../components/data-state'
import { useSalud } from '../api/queries'
import { piezasInicio } from '../lib/inicio'
import { resolverVisor } from './configuracion'
import { AvisosRam } from './visor'

interface Props {
  introduccion: ReactNode
  piezas: components['schemas']['ConfigurationComponent'][]
  total: number
  categorias: number
}

/** Un solo lienzo compartido por el montaje y el detalle de la pieza. */
export function InicioModelo({ introduccion, piezas, total, categorias }: Props) {
  const salud = useSalud()
  const raiz = useRef<HTMLDivElement>(null)
  const lienzo = useRef<HTMLDivElement>(null)
  const principal = useRef<HTMLDivElement>(null)
  const detalle = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'fallo'>('cargando')
  const destacada = piezas.find(({ category }) => category === 'gpu')
  const resolucion = resolverVisor(piezasInicio(piezas))

  useEffect(() => {
    let cancelado = false
    let liberar: (() => void) | undefined
    setEstado('cargando')
    // `three` y los modelos solo se importan después del montaje del cliente.
    void import('./inicio-modelo-3d').then(({ montarInicio }) => {
      if (cancelado || !raiz.current || !lienzo.current || !principal.current || !detalle.current) return
      liberar = montarInicio({ raiz: raiz.current, lienzo: lienzo.current, principal: principal.current, detalle: detalle.current,
        piezas: resolverVisor(piezasInicio(piezas)).piezas,
        mostrarDetalle: destacada?.component.model_key != null,
        alListo: () => setEstado('listo'), alFallar: () => setEstado('fallo'),
      })
    }).catch(() => { if (!cancelado) setEstado('fallo') })
    return () => { cancelado = true; liberar?.() }
  }, [piezas, destacada?.component.model_key])

  return (
    <div ref={raiz} className="relative grid min-w-0 lg:grid-cols-12">
      {introduccion}
      <div className="relative order-1 bg-accent p-gutter-md text-on-accent lg:order-2 lg:col-span-6">
        <div ref={principal} aria-hidden="true" className="relative h-80 sm:h-96">
          <span className="absolute top-0 left-0 size-1.5 bg-on-accent" />
          <span className="absolute top-0 right-0 size-1.5 bg-on-accent" />
          <span className="absolute bottom-0 left-0 size-1.5 bg-on-accent" />
          <span className="absolute right-0 bottom-0 size-1.5 bg-on-accent" />
        </div>
        <p className="relative z-10 text-label-sm uppercase">Montaje representativo · no validado</p>
        <p className="relative z-10 mt-gutter-xs text-body-sm">Modelos por tipo de pieza.<span className="motion-reduce:hidden"> Desplázate para ensamblar.</span></p>
        {estado !== 'listo' && <p role={estado === 'fallo' ? 'alert' : 'status'} className="relative z-10 mt-gutter-sm text-body-sm">{estado === 'fallo' ? 'Visor 3D no disponible' : 'Cargando visor 3D…'}</p>}
      </div>
      <aside className="order-3 min-w-0 border-t border-outline-variant bg-inverse-surface p-gutter-md text-inverse-on-surface lg:col-span-3 lg:border-t-0 lg:border-l" aria-label="Registro del catálogo">
        <h2 className="text-label-sm uppercase">Registro / dataset</h2>
        <div ref={detalle} aria-hidden="true" className="relative h-40">
          <span className="absolute top-0 left-0">⌜</span><span className="absolute top-0 right-0">⌝</span><span className="absolute bottom-0 left-0">⌞</span><span className="absolute right-0 bottom-0">⌟</span>
          {destacada?.component.model_key == null && <span className="flex h-full items-center justify-center"><Icono nombre="gpu" className="size-10" /></span>}
        </div>
        <p className="relative z-10 mt-gutter-sm text-body-sm">{destacada?.component.name ?? 'Sin tarjeta gráfica en el catálogo'}</p>
        <dl className="relative z-10 mt-gutter-lg divide-y divide-current font-mono text-mono-sm tabular-nums">
          <div className="flex justify-between gap-gutter-sm py-gutter-sm"><dt>Piezas</dt><dd>{total.toLocaleString('es')}</dd></div>
          <div className="flex justify-between gap-gutter-sm py-gutter-sm"><dt>Categorías</dt><dd>{categorias}</dd></div>
          <div className="py-gutter-sm"><dt>Fecha del último dato</dt><dd className="mt-gutter-xs">No publicada por la API</dd></div>
        </dl>
        <div className="relative z-10 mt-gutter-md border-t border-current pt-gutter-md">
          <h3 className="mb-gutter-sm text-label-sm uppercase">Estado del servicio</h3>
          <Consulta consulta={salud} mensajeCarga="Comprobando servicio…">{(estado) => <p className="flex gap-gutter-sm text-body-sm"><Icono nombre={estado.status === 'ok' && estado.database === 'ok' ? 'check' : 'warning'} />{estado.status === 'ok' && estado.database === 'ok' ? 'API y base de datos operativas.' : 'La base de datos no está disponible.'}</p>}</Consulta>
        </div>
      </aside>
      <div ref={lienzo} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10" />
      <details className="relative z-10 order-4 border-t border-outline-variant bg-surface p-gutter-md text-on-surface lg:col-span-9">
        <summary className="min-h-11 cursor-pointer content-center text-label-sm">Piezas representadas en el montaje</summary>
        <ul className="space-y-gutter-xs text-body-sm">{piezas.map(({ component }) => <li key={component.id}>{component.name}</li>)}</ul>
        <AvisosRam avisos={resolucion.avisos} />
        <p className="mt-gutter-sm text-body-sm text-on-surface-variant">Muestra del catálogo, no una recomendación de compra. Revisa las piezas en el armador.</p>
      </details>
    </div>
  )
}
