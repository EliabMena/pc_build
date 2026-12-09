import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  guardarConfiguracion,
  obtenerComponente,
  obtenerVistaPreviaConfiguracion,
  verificarCompatibilidad,
} from '../api/server'
import { useMutation } from '@tanstack/react-query'
import { EstadoVacio } from '../components/data-state'
import { CampoEnlace } from '../components/campo-enlace'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import { ResumenConfiguracion } from '../components/config-summary'
import { InformeCompatibilidad } from '../components/compatibility-report'
import type { components } from '../api/schema'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseTarjeta,
} from '../components/ui'
import { CATEGORIAS } from '../lib/categories'
import {
  claseResaltado,
  etiquetaSeveridad,
  iconoSeveridad,
  lineasConfiguracion,
  severidadPorPieza,
  type CompatibilityReport,
  type Severity,
} from '../lib/compatibilidad'
import { formatearPrecio } from '../lib/format'
import {
  aplicarErrorSiRevisionActual,
  aplicarSiRevisionActual,
  previsualizarSiVigente,
  revisionesTrasEdicion,
  revisionesTrasGuardar,
  type RevisionesBorrador,
} from '../lib/guardado-configuracion'
import {
  actualizarCantidad,
  CLAVE_MI_CONFIGURACION,
  leerPiezas,
  quitarPieza,
  type PiezaElegida,
} from '../lib/mi-configuracion'
import { claseDisposicionArmador, claseResumenArmador } from '../lib/armador-layout'
import { copiarEnlaceSiVigente } from '../lib/share'
import { Visor } from '../visor/visor'
import {
  modulosDeVistaPrevia,
  piezasConModulos,
} from '../visor/configuracion'
import { medidasDeEspecificaciones, type MedidasPieza } from '../visor/dimensiones'

export const Route = createFileRoute('/armador')({
  component: Armador,
})

const TEXTO_RESALTADO: Record<Severity, string> = {
  error: 'text-error',
  advertencia: 'text-warning',
  no_verificable: 'text-unverified',
  informacion: 'text-on-surface-variant',
}

function Armador() {
  const [piezas, setPiezas] = useState<PiezaElegida[]>([])
  const [resumenApi, setResumenApi] = useState<components['schemas']['ConfigurationSummary'] | null>(null)
  const [componentesPreview, setComponentesPreview] = useState<components['schemas']['ConfigurationComponent'][]>([])
  const [informeApi, setInformeApi] = useState<CompatibilityReport | null>(null)
  const [listo, setListo] = useState(false)
  const [enlace, setEnlace] = useState<string | null>(null)
  const [estadoCopia, setEstadoCopia] = useState<'copiado' | 'error' | null>(null)
  const [errorGuardar, setErrorGuardar] = useState(false)
  const [cargandoPreview, setCargandoPreview] = useState(false)
  const [errorPreview, setErrorPreview] = useState(false)
  const [cargandoCompat, setCargandoCompat] = useState(false)
  const [errorCompat, setErrorCompat] = useState(false)
  const [revalidaciones, setRevalidaciones] = useState(0)
  const [visorAbierto, setVisorAbierto] = useState(true)
  const [medidasPiezas, setMedidasPiezas] = useState<Map<number, MedidasPieza>>(new Map())
  const revisiones = useRef<RevisionesBorrador>({ guardado: 0, vistaPrevia: 0 })
  const guardar = useMutation({
    mutationFn: async (solicitud: { revision: number; piezas: PiezaElegida[] }) =>
      guardarConfiguracion({
        data: solicitud.piezas.map((pieza) => ({
          component_id: pieza.id,
          category: pieza.category,
          quantity: pieza.quantity,
        })),
      }),
    onSuccess: (resultado, solicitud) => {
      aplicarSiRevisionActual(solicitud.revision, revisiones.current.guardado, resultado, (actual) => {
        if (actual.ok) {
          setEnlace(`${window.location.origin}/configuracion/${actual.data.public_id}`)
          setResumenApi(actual.data.summary)
          setErrorGuardar(false)
        } else {
          setErrorGuardar(true)
        }
      })
    },
    onError: (_error, solicitud) => {
      aplicarErrorSiRevisionActual(solicitud.revision, revisiones.current.guardado, () => {
        setErrorGuardar(true)
      })
    },
  })

  useEffect(() => {
    setPiezas(leerPiezas(window.localStorage))
    setListo(true)
    const sincronizar = (evento: StorageEvent) => {
      if (evento.key === CLAVE_MI_CONFIGURACION) {
        revisiones.current = revisionesTrasEdicion(revisiones.current)
        setPiezas(leerPiezas(window.localStorage))
        setEnlace(null)
        setResumenApi(null)
        setComponentesPreview([])
        setInformeApi(null)
        setEstadoCopia(null)
        setErrorGuardar(false)
        guardar.reset()
      }
    }
    window.addEventListener('storage', sincronizar)
    return () => window.removeEventListener('storage', sincronizar)
  }, [])

  useEffect(() => {
    if (!listo) return
    const revision = revisiones.current.vistaPrevia
    setResumenApi(null)
    setComponentesPreview([])
    setErrorPreview(false)
    if (piezas.length === 0) {
      setCargandoPreview(false)
      return
    }
    setCargandoPreview(true)
    const cancelarPreview = previsualizarSiVigente(
      revision,
      () => revisiones.current.vistaPrevia,
      () => obtenerVistaPreviaConfiguracion({ data: lineasConfiguracion(piezas) }),
      (resultado) => {
        setCargandoPreview(false)
        if (resultado.ok) {
          setResumenApi(resultado.data.summary)
          setComponentesPreview(resultado.data.components)
        } else {
          setErrorPreview(true)
        }
      },
      () => {
        setCargandoPreview(false)
        setErrorPreview(true)
      },
    )
    return cancelarPreview
  }, [piezas, listo])

  useEffect(() => {
    if (!listo) return
    const revision = revisiones.current.guardado
    setInformeApi(null)
    setErrorCompat(false)
    if (piezas.length === 0) {
      setCargandoCompat(false)
      return
    }
    setCargandoCompat(true)
    const cancelarCompat = previsualizarSiVigente(
      revision,
      () => revisiones.current.guardado,
      () => verificarCompatibilidad({ data: lineasConfiguracion(piezas) }),
      (resultado) => {
        setCargandoCompat(false)
        if (resultado.ok) {
          setInformeApi(resultado.data)
        } else {
          setErrorCompat(true)
        }
      },
      () => {
        setCargandoCompat(false)
        setErrorCompat(true)
      },
    )
    return cancelarCompat
  }, [piezas, listo, revalidaciones])

  // Medidas reales de cada pieza (spec 4.5). Se consultan al detalle del
  // catálogo cuando cambian los identificadores; si una consulta falla, el
  // visor deja esa pieza con las medidas nominales del modelo.
  const firmaMedidas = piezas
    .map((pieza) => pieza.id)
    .sort((a, b) => a - b)
    .join(',')
  useEffect(() => {
    if (!listo || firmaMedidas === '') {
      setMedidasPiezas(new Map())
      return
    }
    let vigente = true
    const cargar = async () => {
      const pares = await Promise.all(
        piezas.map(async (pieza) => {
          try {
            const resultado = await obtenerComponente({ data: { id: pieza.id } })
            return resultado.ok
              ? ([
                  pieza.id,
                  medidasDeEspecificaciones(pieza.category, resultado.data.specs),
                ] as const)
              : null
          } catch {
            return null
          }
        }),
      )
      if (!vigente) return
      const mapa = new Map<number, MedidasPieza>()
      for (const par of pares) {
        if (par !== null) mapa.set(par[0], par[1])
      }
      setMedidasPiezas(mapa)
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [listo, firmaMedidas])

  function actualizar(accion: (almacen: Storage) => PiezaElegida[]) {
    revisiones.current = revisionesTrasEdicion(revisiones.current)
    setPiezas(accion(window.localStorage))
    setEnlace(null)
    setResumenApi(null)
    setComponentesPreview([])
    setInformeApi(null)
    setEstadoCopia(null)
    setErrorGuardar(false)
    guardar.reset()
  }

  function guardarBorrador() {
    const siguientes = revisionesTrasGuardar(revisiones.current)
    revisiones.current = siguientes
    setRevalidaciones((cantidad) => cantidad + 1)
    setEnlace(null)
    setEstadoCopia(null)
    setErrorGuardar(false)
    guardar.mutate({
      revision: siguientes.guardado,
      piezas: piezas.map((pieza) => ({ ...pieza })),
    })
  }

  if (!listo) return <p role="status" className="text-body-md text-on-surface-variant">Cargando configuración…</p>

  const porCategoria = new Map(piezas.filter((pieza) => pieza.category !== 'storage').map((pieza) => [pieza.category, pieza]))
  const severidadPiezas = informeApi === null ? new Map<number, Severity>() : severidadPorPieza(informeApi.results)
  const piezasVisor = piezasConModulos(
    piezas.map((pieza) => ({
      ...pieza,
      nombre: pieza.name,
      medidas: medidasPiezas.get(pieza.id),
    })),
    modulosDeVistaPrevia(componentesPreview),
  )

  return (
    <div>
      <PageHeader
        eyebrow="Armador"
        titulo="Arma tu configuración"
        descripcion="Elige piezas del catálogo. Tu avance queda guardado en este navegador; al guardar, obtendrás un enlace público de solo lectura."
        acciones={<Link to="/catalogo" search={{ categoria: 'cpu' }} className={claseBotonPrimario}>Elegir piezas</Link>}
      />

      <div className={claseDisposicionArmador}>
        <div className="min-w-0">
          <section aria-labelledby="espacios" className="mb-section">
            <h2 id="espacios" className="mb-gutter-md text-headline-md text-on-surface">Espacios de la configuración</h2>
            <ul className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-4">
              {CATEGORIAS.filter((categoria) => categoria.id !== 'storage').map((categoria) => {
                const pieza = porCategoria.get(categoria.id)
                const severidad = pieza === undefined ? undefined : severidadPiezas.get(pieza.id)
                return (
                  <li key={categoria.id} className={`${claseTarjeta} flex flex-col gap-gutter-sm ${severidad === undefined ? '' : claseResaltado(severidad)}`}>
                    <p className="text-label-sm text-on-surface-variant">{categoria.nombre}</p>
                    {pieza ? <>
                      <h3 className="text-title-md text-on-surface">{pieza.name}</h3>
                      <p className="text-body-sm text-on-surface-variant">{pieza.brand} · {formatearPrecio(pieza.reference_price)}</p>
                      {severidad !== undefined ? <p className={`flex items-center gap-gutter-xs text-label-sm ${TEXTO_RESALTADO[severidad]}`}><Icono nombre={iconoSeveridad(severidad)} className="size-4" />{etiquetaSeveridad(severidad)}</p> : null}
                      {pieza.category === 'memory' ? <label className="text-body-sm text-on-surface">Kits de memoria
                        <input aria-label="Cantidad de kits de memoria" type="number" min="1" max="32767" value={pieza.quantity} onChange={(evento) => actualizar((almacen) => actualizarCantidad(almacen, pieza.id, Number(evento.target.value)))} className="mt-gutter-xs min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm" />
                      </label> : null}
                      <div className="mt-auto flex flex-wrap gap-gutter-xs">
                        <Link to="/catalogo" search={{ categoria: categoria.id }} className={claseBotonSecundario}>Cambiar</Link>
                        <button type="button" className={claseBotonSecundario} onClick={() => actualizar((almacen) => quitarPieza(almacen, pieza.id))}>Quitar</button>
                      </div>
                    </> : <Link to="/catalogo" search={{ categoria: categoria.id }} className={`${claseBotonSecundario} mt-auto self-start`}>Elegir <Icono nombre="chevronRight" className="size-4" /></Link>}
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-labelledby="almacenamiento" className="mb-section">
            <div className="mb-gutter-md flex flex-wrap items-end justify-between gap-gutter-sm">
              <div><h2 id="almacenamiento" className="text-headline-md text-on-surface">Almacenamiento</h2><p className="mt-gutter-xs text-body-sm text-on-surface-variant">Puedes agregar varias unidades.</p></div>
              <Link to="/catalogo" search={{ categoria: 'storage' }} className={claseBotonSecundario}>Agregar unidad</Link>
            </div>
            {piezas.filter((pieza) => pieza.category === 'storage').length === 0 ? <EstadoVacio titulo="Sin unidades elegidas" detalle="Agrega una o varias unidades desde el catálogo." /> : <ul className="grid gap-gutter-sm sm:grid-cols-2">{piezas.filter((pieza) => pieza.category === 'storage').map((pieza) => {
              const severidad = severidadPiezas.get(pieza.id)
              return <li key={pieza.id} className={`${claseTarjeta} flex items-center justify-between gap-gutter-sm ${severidad === undefined ? '' : claseResaltado(severidad)}`}><div><p className="text-title-md text-on-surface">{pieza.name}</p><p className="text-body-sm text-on-surface-variant">{pieza.brand} · {formatearPrecio(pieza.reference_price)}</p>{severidad !== undefined ? <p className={`flex items-center gap-gutter-xs text-label-sm ${TEXTO_RESALTADO[severidad]}`}><Icono nombre={iconoSeveridad(severidad)} className="size-4" />{etiquetaSeveridad(severidad)}</p> : null}<label className="mt-gutter-sm block text-body-sm text-on-surface">Unidades<input aria-label={`Cantidad de ${pieza.name}`} type="number" min="1" max="32767" value={pieza.quantity} onChange={(evento) => actualizar((almacen) => actualizarCantidad(almacen, pieza.id, Number(evento.target.value)))} className="mt-gutter-xs min-h-11 w-28 rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm" /></label></div><button type="button" className={claseBotonSecundario} onClick={() => actualizar((almacen) => quitarPieza(almacen, pieza.id))}>Quitar</button></li>
            })}</ul>}
          </section>

          <section aria-labelledby="compatibilidad" className="mb-section">
            <h2 id="compatibilidad" className="mb-gutter-md text-headline-md text-on-surface">Compatibilidad</h2>
            <InformeCompatibilidad
              informe={informeApi}
              piezasCount={piezas.length}
              estado={cargandoCompat ? 'cargando' : errorCompat ? 'error' : undefined}
            />
          </section>

          <section aria-labelledby="visor" className="mb-section">
            <div className="mb-gutter-md flex flex-wrap items-end justify-between gap-gutter-sm">
              <div>
                <h2 id="visor" className="text-headline-md text-on-surface">Vista 3D</h2>
                <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
                  La escena se carga en tu navegador y muestra las piezas de tu configuración
                  actual. Se actualiza al agregar o quitar piezas; si quitas una, desaparece del
                  visor.
                </p>
              </div>
              <button
                type="button"
                className={claseBotonSecundario}
                aria-expanded={visorAbierto}
                aria-controls="visor-3d"
                onClick={() => setVisorAbierto((abierto) => !abierto)}
              >
                <Icono nombre="box" className="size-4" />
                {visorAbierto ? 'Ocultar vista 3D' : 'Abrir vista 3D'}
              </button>
            </div>
            <div id="visor-3d">
              {visorAbierto ? (
                piezas.length === 0 ? (
                  <EstadoVacio
                    titulo="Aún no hay piezas para montar"
                    detalle="Agrega piezas desde el catálogo y el montaje 3D se actualizará aquí automáticamente."
                  />
                ) : (
                  <Visor piezas={piezasVisor} informe={informeApi} />
                )
              ) : (
                <EstadoVacio
                  titulo="Vista 3D cerrada"
                  detalle="Ábrela para cargar el visor. Mientras tanto, el resto de la aplicación funciona igual."
                />
              )}
            </div>
          </section>
        </div>

        <aside aria-labelledby="resumen" className={claseResumenArmador}>
          <h2 id="resumen" className="mb-gutter-sm text-title-md text-on-surface">Resumen de la configuración</h2>
          <ResumenConfiguracion
            resumen={resumenApi}
            piezasCount={piezas.length}
            estado={cargandoPreview ? 'cargando' : errorPreview ? 'error' : undefined}
            columnas={1}
          />
          <div className="mt-gutter-sm flex flex-wrap items-center gap-gutter-sm">
            <button type="button" disabled={piezas.length === 0 || guardar.isPending} onClick={guardarBorrador} className={claseBotonPrimario}>{guardar.isPending ? 'Guardando…' : 'Guardar y crear enlace'}</button>
            {enlace ? <a href={enlace} className={claseBotonSecundario}>Abrir configuración compartida</a> : null}
            {enlace ? <button type="button" className={claseBotonSecundario} onClick={() => { const revision = revisiones.current.guardado; void copiarEnlaceSiVigente(enlace, (texto) => navigator.clipboard.writeText(texto), revision, () => revisiones.current.guardado, (copiado) => setEstadoCopia(copiado ? 'copiado' : 'error')) }}>Copiar enlace</button> : null}
            {estadoCopia === 'copiado' ? <p role="status" className="text-body-sm text-success">Enlace copiado.</p> : null}
            {estadoCopia === 'error' ? <p role="alert" className="text-body-sm text-error">No se pudo copiar el enlace. Selecciónalo y cópialo manualmente.</p> : null}
            {estadoCopia === 'error' && enlace ? <CampoEnlace enlace={enlace} /> : null}
            {errorGuardar ? <p role="alert" className="text-body-sm text-error">No se pudo guardar la configuración. Inténtalo de nuevo.</p> : null}
          </div>
        </aside>
      </div>
    </div>
  )
}
