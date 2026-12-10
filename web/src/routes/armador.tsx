import { createFileRoute } from '@tanstack/react-router'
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
import { SelectorPieza } from '../components/selector-pieza'
import type { components } from '../api/schema'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseTarjeta,
} from '../components/ui'
import { CATEGORIAS, type Categoria } from '../lib/categories'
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
  agregarPieza,
  CLAVE_MI_CONFIGURACION,
  leerPiezas,
  quitarPieza,
  reemplazarPieza,
  type PiezaElegida,
} from '../lib/mi-configuracion'
import {
  claseArmador,
  claseColumnaEspacios,
  claseLateralArmador,
  claseListaEspacios,
  claseResumenArmador,
  claseVisorArmador,
} from '../lib/armador-layout'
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

type ComponentSummary = components['schemas']['ComponentSummary']

interface SeleccionModal {
  categoria: Categoria
  /** Sin identificador, el selector agrega; con él, reemplaza esa pieza. */
  piezaActualId?: number
}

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
  const [seleccion, setSeleccion] = useState<SeleccionModal | null>(null)
  const [focoPendiente, setFocoPendiente] = useState<number | null>(null)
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

  // Tras elegir en el modal, el control que lo abrió puede desaparecer (por
  // ejemplo, Elegir pasa a Cambiar). El foco va al control de la pieza nueva.
  useEffect(() => {
    if (seleccion !== null || focoPendiente === null) {
      return
    }
    const control = document.querySelector<HTMLElement>(
      `[data-foco-pieza="${focoPendiente}"]`,
    )
    control?.focus({ preventScroll: true })
    setFocoPendiente(null)
  }, [seleccion, focoPendiente, piezas])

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

  function abrirSelector(categoria: Categoria, piezaActualId?: number) {
    setSeleccion({ categoria, piezaActualId })
  }

  function elegirPieza(pieza: ComponentSummary) {
    if (seleccion === null) {
      return
    }
    const piezaActualId = seleccion.piezaActualId
    actualizar((almacen) =>
      piezaActualId === undefined
        ? agregarPieza(almacen, pieza)
        : reemplazarPieza(almacen, piezaActualId, pieza),
    )
    setFocoPendiente(pieza.id)
    setSeleccion(null)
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
  const unidades = piezas.filter((pieza) => pieza.category === 'storage')
  const severidadPiezas = informeApi === null ? new Map<number, Severity>() : severidadPorPieza(informeApi.results)
  const piezasVisor = piezasConModulos(
    piezas.map((pieza) => ({
      ...pieza,
      nombre: pieza.name,
      medidas: medidasPiezas.get(pieza.id),
    })),
    modulosDeVistaPrevia(componentesPreview),
  )

  const primeraVacia =
    CATEGORIAS.find(
      (categoria) => categoria.id !== 'storage' && !porCategoria.has(categoria.id),
    )?.id ?? 'cpu'

  return (
    <div>
      <PageHeader
        eyebrow="Armador"
        titulo="Arma tu configuración"
        descripcion="Elige cada pieza sin salir del armador. Tu avance queda guardado en este navegador; al guardar, obtendrás un enlace público de solo lectura."
        acciones={
          <button
            type="button"
            className={claseBotonPrimario}
            aria-haspopup="dialog"
            onClick={() => abrirSelector(primeraVacia)}
          >
            <Icono nombre="search" className="size-5" />
            Elegir pieza
          </button>
        }
      />

      <div className={claseArmador}>
        <div className={claseColumnaEspacios}>
          <section aria-labelledby="espacios">
            <div className="mb-gutter-sm flex items-center justify-between gap-gutter-sm">
              <h2 id="espacios" className="text-title-md text-on-surface">
                Espacios de la configuración
              </h2>
              <span className="rounded-full bg-surface-container px-gutter-sm py-gutter-xs text-label-sm text-on-surface-variant tabular-nums">
                {porCategoria.size} de {CATEGORIAS.length - 1}
              </span>
            </div>
            <ul className={claseListaEspacios}>
              {CATEGORIAS.filter((categoria) => categoria.id !== 'storage').map(
                (categoria) => {
                  const pieza = porCategoria.get(categoria.id)
                  const severidad =
                    pieza === undefined ? undefined : severidadPiezas.get(pieza.id)
                  return (
                    <li
                      key={categoria.id}
                      className={`${claseTarjeta} flex flex-col gap-gutter-sm p-gutter-sm ${
                        severidad === undefined ? '' : claseResaltado(severidad)
                      }`}
                    >
                      <div className="flex items-start gap-gutter-sm">
                        <Icono
                          nombre={categoria.icono}
                          className="mt-gutter-xs size-5 shrink-0 text-on-surface-variant"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                            {categoria.nombre}
                          </p>
                          {pieza ? (
                            <>
                              <h3 className="text-body-md font-semibold text-on-surface">
                                {pieza.name}
                              </h3>
                              <p className="text-body-sm text-on-surface-variant">
                                {pieza.brand} · {formatearPrecio(pieza.reference_price)}
                              </p>
                            </>
                          ) : (
                            <p className="text-body-sm text-on-surface-variant">
                              Sin seleccionar
                            </p>
                          )}
                        </div>
                      </div>
                      {severidad !== undefined ? (
                        <p
                          className={`flex items-center gap-gutter-xs text-label-sm ${
                            TEXTO_RESALTADO[severidad]
                          }`}
                        >
                          <Icono
                            nombre={iconoSeveridad(severidad)}
                            className="size-4"
                          />
                          {etiquetaSeveridad(severidad)}
                        </p>
                      ) : null}
                      {pieza?.category === 'memory' ? (
                        <label className="text-body-sm text-on-surface">
                          Kits de memoria
                          <input
                            aria-label="Cantidad de kits de memoria"
                            type="number"
                            min="1"
                            max="32767"
                            value={pieza.quantity}
                            onChange={(evento) =>
                              actualizar((almacen) =>
                                actualizarCantidad(
                                  almacen,
                                  pieza.id,
                                  Number(evento.target.value),
                                ),
                              )
                            }
                            className="mt-gutter-xs min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm"
                          />
                        </label>
                      ) : null}
                      <div className="mt-auto flex flex-wrap gap-gutter-xs">
                        {pieza ? (
                          <>
                            <button
                              type="button"
                              className={claseBotonSecundario}
                              aria-haspopup="dialog"
                              data-foco-pieza={pieza.id}
                              onClick={() => abrirSelector(categoria.id, pieza.id)}
                            >
                              Cambiar
                            </button>
                            <button
                              type="button"
                              className={claseBotonSecundario}
                              onClick={() =>
                                actualizar((almacen) => quitarPieza(almacen, pieza.id))
                              }
                            >
                              Quitar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className={claseBotonSecundario}
                            aria-haspopup="dialog"
                            onClick={() => abrirSelector(categoria.id)}
                          >
                            Elegir
                            <Icono nombre="chevronRight" className="size-4" />
                          </button>
                        )}
                      </div>
                    </li>
                  )
                },
              )}
            </ul>
          </section>

          <section aria-labelledby="almacenamiento">
            <div className="mb-gutter-sm flex items-center justify-between gap-gutter-sm">
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <h2 id="almacenamiento" className="text-title-md text-on-surface">
                  Almacenamiento
                </h2>
                <span className="rounded-full bg-surface-container px-gutter-sm py-gutter-xs text-label-sm text-on-surface-variant tabular-nums">
                  {unidades.length} {unidades.length === 1 ? 'unidad' : 'unidades'}
                </span>
              </div>
              <button
                type="button"
                className={claseBotonSecundario}
                aria-label="Agregar unidad"
                aria-haspopup="dialog"
                onClick={() => abrirSelector('storage')}
              >
                <Icono nombre="box" className="size-4" />
                Agregar
              </button>
            </div>
            {unidades.length === 0 ? (
              <EstadoVacio
                titulo="Sin unidades elegidas"
                detalle="Agrega una o varias unidades sin salir del armador."
              />
            ) : (
              <ul className="flex flex-col gap-gutter-sm">
                {unidades.map((pieza) => {
                  const severidad = severidadPiezas.get(pieza.id)
                  return (
                    <li
                      key={pieza.id}
                      className={`${claseTarjeta} flex flex-col gap-gutter-sm p-gutter-sm ${
                        severidad === undefined ? '' : claseResaltado(severidad)
                      }`}
                    >
                      <div className="flex items-start gap-gutter-sm">
                        <Icono
                          nombre="storage"
                          className="mt-gutter-xs size-5 shrink-0 text-on-surface-variant"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-body-md font-semibold text-on-surface">
                            {pieza.name}
                          </h3>
                          <p className="text-body-sm text-on-surface-variant">
                            {pieza.brand} · {formatearPrecio(pieza.reference_price)}
                          </p>
                          {severidad !== undefined ? (
                            <p
                              className={`mt-gutter-xs flex items-center gap-gutter-xs text-label-sm ${
                                TEXTO_RESALTADO[severidad]
                              }`}
                            >
                              <Icono
                                nombre={iconoSeveridad(severidad)}
                                className="size-4"
                              />
                              {etiquetaSeveridad(severidad)}
                            </p>
                          ) : null}
                          <label className="mt-gutter-sm block text-body-sm text-on-surface">
                            Unidades
                            <input
                              aria-label={`Cantidad de ${pieza.name}`}
                              type="number"
                              min="1"
                              max="32767"
                              value={pieza.quantity}
                              onChange={(evento) =>
                                actualizar((almacen) =>
                                  actualizarCantidad(
                                    almacen,
                                    pieza.id,
                                    Number(evento.target.value),
                                  ),
                                )
                              }
                              className="mt-gutter-xs min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm"
                            />
                          </label>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-gutter-xs">
                        <button
                          type="button"
                          className={claseBotonSecundario}
                          aria-haspopup="dialog"
                          data-foco-pieza={pieza.id}
                          onClick={() => abrirSelector('storage', pieza.id)}
                        >
                          Cambiar
                        </button>
                        <button
                          type="button"
                          className={claseBotonSecundario}
                          onClick={() =>
                            actualizar((almacen) => quitarPieza(almacen, pieza.id))
                          }
                        >
                          Quitar
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <div className={claseVisorArmador}>
          <section
            aria-labelledby="visor"
            className={`${claseTarjeta} flex flex-col gap-gutter-md`}
          >
            <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
              <div>
                <h2 id="visor" className="text-title-md text-on-surface">
                  Vista 3D
                </h2>
                <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
                  La escena se carga en tu navegador y muestra las piezas de tu configuración
                  actual. Se actualiza al agregar, cambiar o quitar piezas.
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
                    detalle="Elige piezas con el botón Elegir y el montaje 3D se actualizará aquí automáticamente."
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

        <aside className={claseLateralArmador}>
          <section aria-labelledby="resumen" className={claseResumenArmador}>
            <h2 id="resumen" className="mb-gutter-sm text-title-md text-on-surface">
              Resumen de la configuración
            </h2>
            <ResumenConfiguracion
              resumen={resumenApi}
              piezasCount={piezas.length}
              estado={cargandoPreview ? 'cargando' : errorPreview ? 'error' : undefined}
              columnas={1}
            />
            <div className="mt-gutter-sm flex flex-wrap items-center gap-gutter-sm">
              <button
                type="button"
                disabled={piezas.length === 0 || guardar.isPending}
                onClick={guardarBorrador}
                className={claseBotonPrimario}
              >
                {guardar.isPending ? 'Guardando…' : 'Guardar y crear enlace'}
              </button>
              {enlace ? (
                <a href={enlace} className={claseBotonSecundario}>
                  Abrir configuración compartida
                </a>
              ) : null}
              {enlace ? (
                <button
                  type="button"
                  className={claseBotonSecundario}
                  onClick={() => {
                    const revision = revisiones.current.guardado
                    void copiarEnlaceSiVigente(
                      enlace,
                      (texto) => navigator.clipboard.writeText(texto),
                      revision,
                      () => revisiones.current.guardado,
                      (copiado) => setEstadoCopia(copiado ? 'copiado' : 'error'),
                    )
                  }}
                >
                  Copiar enlace
                </button>
              ) : null}
              {estadoCopia === 'copiado' ? (
                <p role="status" className="text-body-sm text-success">
                  Enlace copiado.
                </p>
              ) : null}
              {estadoCopia === 'error' ? (
                <p role="alert" className="text-body-sm text-error">
                  No se pudo copiar el enlace. Selecciónalo y cópialo manualmente.
                </p>
              ) : null}
              {estadoCopia === 'error' && enlace ? <CampoEnlace enlace={enlace} /> : null}
              {errorGuardar ? (
                <p role="alert" className="text-body-sm text-error">
                  No se pudo guardar la configuración. Inténtalo de nuevo.
                </p>
              ) : null}
            </div>
          </section>

          <section aria-labelledby="compatibilidad">
            <h2 id="compatibilidad" className="mb-gutter-sm text-title-md text-on-surface">
              Compatibilidad
            </h2>
            <InformeCompatibilidad
              informe={informeApi}
              piezasCount={piezas.length}
              estado={cargandoCompat ? 'cargando' : errorCompat ? 'error' : undefined}
            />
          </section>
        </aside>
      </div>

      {seleccion !== null ? (
        <SelectorPieza
          categoria={seleccion.categoria}
          piezaActualId={seleccion.piezaActualId}
          alCerrar={() => setSeleccion(null)}
          alElegir={elegirPieza}
        />
      ) : null}
    </div>
  )
}
