import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  guardarConfiguracion,
  obtenerComponente,
  obtenerVistaPreviaConfiguracion,
  verificarCompatibilidad,
} from '../api/server'
import { useMutation } from '@tanstack/react-query'
import { CampoEnlace } from '../components/campo-enlace'
import { FilaEspacio } from '../components/fila-espacio'
import { InformeCompatibilidad } from '../components/compatibility-report'
import { ResumenArmador } from '../components/resumen-armador'
import { SelectorPieza } from '../components/selector-pieza'
import type { components } from '../api/schema'
import { claseBotonPrimario, claseBotonSecundario } from '../components/ui'
import { CATEGORIAS, type Categoria } from '../lib/categories'
import {
  lineasConfiguracion,
  severidadPorPieza,
  type CompatibilityReport,
  type Severity,
} from '../lib/compatibilidad'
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
  claseArmadorAncho,
  claseColumnaEspacios,
  claseRejillaArmador,
  claseResumenArmador,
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

interface FilaArmador {
  clave: string
  categoria: string
  pieza?: PiezaElegida
}

/** Etiquetas cortas para las filas de 340px; el nombre completo sigue en el modal. */
const ETIQUETA_ESPACIO: Record<Categoria, string> = {
  cpu: 'Procesador',
  motherboard: 'Placa',
  memory: 'RAM',
  gpu: 'GPU',
  storage: 'Unidad',
  psu: 'Fuente',
  case: 'Gabinete',
  cooler: 'Cooler',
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
  const severidadPiezas: Map<number, Severity> =
    informeApi === null ? new Map() : severidadPorPieza(informeApi.results)
  const piezasVisor = piezasConModulos(
    piezas.map((pieza) => ({
      ...pieza,
      nombre: pieza.name,
      medidas: medidasPiezas.get(pieza.id),
    })),
    modulosDeVistaPrevia(componentesPreview),
  )

  const filas: FilaArmador[] = CATEGORIAS.filter(
    (categoria) => categoria.id !== 'storage',
  ).map((categoria) => ({
    clave: categoria.id,
    categoria: ETIQUETA_ESPACIO[categoria.id],
    pieza: porCategoria.get(categoria.id),
  }))
  for (const pieza of piezas.filter((pieza) => pieza.category === 'storage')) {
    filas.push({ clave: `storage-${pieza.id}`, categoria: ETIQUETA_ESPACIO.storage, pieza })
  }
  filas.push({ clave: 'storage-suma', categoria: 'Almacenamiento' })

  return (
    <div className={claseArmadorAncho}>
      <header className="mb-gutter-md sm:mb-gutter-lg">
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
          Arma tu configuración
        </h1>
        <p className="mt-gutter-xs max-w-2xl text-body-sm text-on-surface-variant">
          Elige cada pieza sin salir del armador. Al guardar obtendrás un enlace público de solo
          lectura.
        </p>
      </header>

      <div className={claseRejillaArmador}>
        <div id="armador-slot-visor-movil" className="armador-slot">
          <Visor piezas={piezasVisor} informe={informeApi} />
        </div>

        <section className={claseColumnaEspacios} aria-labelledby="espacios">
          <h2
            id="espacios"
            className="mb-gutter-sm border-b-2 border-outline pb-gutter-xs text-label-xs tracking-widest text-on-surface-variant uppercase"
          >
            Espacios <span className="font-mono tabular-nums">· {filas.length}</span>
          </h2>
          <ul aria-label="Espacios de la configuración">
            {filas.map((fila, indice) => (
              <FilaEspacio
                key={fila.clave}
                indice={indice + 1}
                categoria={fila.categoria}
                pieza={fila.pieza}
                severidad={
                  fila.pieza === undefined ? undefined : severidadPiezas.get(fila.pieza.id)
                }
                alAbrir={() => {
                  const categoria =
                    fila.pieza?.category ??
                    (fila.clave === 'storage-suma' ? 'storage' : (fila.clave as Categoria))
                  if (categoria === 'storage' && fila.pieza === undefined) {
                    abrirSelector('storage')
                    return
                  }
                  abrirSelector(categoria, fila.pieza?.id)
                }}
                alQuitar={
                  fila.pieza === undefined
                    ? undefined
                    : () => actualizar((almacen) => quitarPieza(almacen, fila.pieza!.id))
                }
                alCambiarCantidad={
                  fila.pieza === undefined
                    ? undefined
                    : (cantidad) =>
                        actualizar((almacen) =>
                          actualizarCantidad(almacen, fila.pieza!.id, cantidad),
                        )
                }
              />
            ))}
          </ul>

          <div className={claseResumenArmador}>
            <ResumenArmador
              resumen={resumenApi}
              piezasCount={piezas.length}
              estado={cargandoPreview ? 'cargando' : errorPreview ? 'error' : undefined}
              informe={informeApi}
              estadoCompat={cargandoCompat ? 'cargando' : errorCompat ? 'error' : undefined}
            />
          </div>

          <div className="mt-gutter-md flex flex-col gap-gutter-sm">
            <button
              type="button"
              disabled={piezas.length === 0 || guardar.isPending}
              onClick={guardarBorrador}
              className={`${claseBotonPrimario} w-full`}
            >
              {guardar.isPending ? 'Guardando…' : 'Guardar y crear enlace'}
            </button>
            {enlace ? (
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <a href={enlace} className={claseBotonSecundario}>
                  Abrir configuración compartida
                </a>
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
              </div>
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

        <div id="armador-slot-controles-movil" className="armador-slot" />
        <div id="armador-slot-visor-escritorio" className="armador-slot" />
        <div id="armador-slot-controles-escritorio" className="armador-slot" />

      </div>

      <section aria-labelledby="compatibilidad" className="mt-section">
        <h2
          id="compatibilidad"
          className="mb-gutter-sm border-b-2 border-outline pb-gutter-xs text-label-xs tracking-widest text-on-surface-variant uppercase"
        >
          Mensajes de compatibilidad
        </h2>
        <InformeCompatibilidad
          informe={informeApi}
          piezasCount={piezas.length}
          estado={cargandoCompat ? 'cargando' : errorCompat ? 'error' : undefined}
        />
      </section>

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
