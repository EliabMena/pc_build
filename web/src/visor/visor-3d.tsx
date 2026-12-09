/**
 * Renderizador del visor 3D (specs 4.1, 4.2, 4.3, 4.4 y 4.7).
 *
 * Este módulo importa `three` y el paquete de modelos: solo entra en el bundle
 * del cliente porque `visor.tsx` lo carga con `lazy` después del montaje.
 *
 * La escena base (4.2) muestra el gabinete centrado, con iluminación que deja
 * ver el interior y el frente, cámara orbital con límites y cámaras
 * predefinidas. En 4.3 cada pieza se monta sobre los anclajes del paquete y en
 * 4.4 las altas y bajas se animan sobre una única escena: no se reconstruye el
 * visor en cada cambio, así una secuencia rápida no duplica piezas. Los cables
 * se generan desde los conectores reales y se ocultan mientras hay movimiento.
 *
 * El visor no decide compatibilidad ni consume datos de piezas: solo dibuja lo
 * que el armador le entrega y lo que el modelo expone. En 4.7 la escena elige
 * un perfil de calidad al abrir y se pausa cuando la pestaña o el contenedor
 * dejan de estar visibles. Con `?fps=1` cuenta sus propios cuadros en pantalla
 * para medir, sin enviar nada.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  INSTRUCCIONES_VISOR,
  atributosVisor,
} from './accesibilidad-visor'
import { construirCablesMontaje } from './cables-montaje'
import {
  mensajeCapturaFallida,
  motivoCaptura,
  type ResultadoCaptura,
} from './captura-visor'
import { elegirCalidad, leerPerfil, type AjustesCalidad } from './calidad-visor'
import type { ModeloCargado } from './carga'
import { iniciarCicloVisor } from './ciclo-visor'
import {
  crearMedidorFps,
  fpsActivo,
  type MedidorFps,
} from './contador-fps'
import {
  avisoRepresentacion,
  firmaPiezas,
  type ConteoRepresentacion,
  type PiezaEnVisor,
} from './configuracion'
import {
  CONTROLES_INICIALES,
  alternarControl,
  controlesIniciales,
  elegirVistaMontaje,
  nombreCaptura,
  type ControlVista,
  type EstadoControlesVista,
  type VistaMontaje,
} from './controles-vista'
import { PanelControlesVista } from './controles-vista-panel'
import { crearEntornoEstudio, type EntornoEstudio } from './entorno-visor'
import type { ResultadoMontaje } from './montaje'
import { crearMontajeAnimado, type MontajeAnimado } from './montaje-animado'
import { cargarModelo } from './registro'
import { accionTeclado } from './seleccion-teclado'
import { esImpactoSeleccionable } from './seleccion-puntero'
import {
  crearSeleccionVisor,
  type PropuestaSeleccion,
} from './seleccion-visor'
import { crearSincronizacion, type Sincronizacion } from './sincronizacion'
import { controlarVisibilidad } from './visibilidad-visor'
import {
  ANGULO_VERTICAL,
  VISTAS_CAMARA,
  VISTA_INICIAL,
  ajustarEncuadre,
  encuadreTrasCambio,
  esVistaConjunto,
  limitesOrbita,
  mantenerCamaraFuera,
  margenCamara,
  mismaCaja,
  planosCamara,
  radioCaja,
  vistaCamara,
  type CajaEscena,
  type VistaCamaraId,
} from './escena'

interface Visor3DProps {
  piezas: readonly PiezaEnVisor[]
  /** Pieza elegida en el contenedor; la vista de pieza sola la aísla. */
  seleccion?: number | null
  /** Fallo fatal de WebGL: el contenedor muestra «Visor 3D no disponible». */
  alFallarWebgl: () => void
  /** Falla la carga de una pieza: aviso recuperable, sin desmontar la escena. */
  alFallarPieza: () => void
  /** La pieza fallida salió del objetivo: el aviso recuperable se retira. */
  alRecuperarPieza: () => void
  /** Pieza tocada en la escena; `null` si se tocó el fondo. */
  alSeleccionar: (componenteId: number | null) => void
}

/** Controles que el componente expone a los botones de cámara. */
interface EscenaMontada {
  aplicarVista: (id: VistaCamaraId) => void
  configurarAnimaciones: (activas: boolean) => void
  configurarControles: (estado: EstadoControlesVista, seleccion: number | null) => void
  agregarPiezas: (cargados: readonly ModeloCargado[]) => void
  retirarPiezas: (objetivo: readonly PiezaEnVisor[]) => void
  presentes: () => ReadonlySet<string>
  enEscena: () => ReadonlySet<string>
  resumen: (objetivo: readonly PiezaEnVisor[]) => ResultadoMontaje
  seleccionables: () => number[]
  suscribirAsentado: (oyente: () => void) => () => void
  /** Captura PNG del lienzo actual; motivo si no se puede completar. */
  capturar: () => ResultadoCaptura
  desmontar: () => void
}

/** Perfil de calidad del equipo; sin navegador usa el perfil prudente. */
function ajustesDelDispositivo(): AjustesCalidad {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return elegirCalidad({
      movil: false,
      nucleos: null,
      memoriaGb: null,
      movimientoReducido: false,
      pixelRatio: 1,
    })
  }
  const navegador = navigator as Navigator & { deviceMemory?: number }
  const movimientoReducido =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return elegirCalidad(
    leerPerfil({
      userAgent: navegador.userAgent,
      maxTouchPoints: navegador.maxTouchPoints,
      hardwareConcurrency: navegador.hardwareConcurrency ?? null,
      deviceMemory: navegador.deviceMemory ?? null,
      movimientoReducido,
      pixelRatio: window.devicePixelRatio,
    }),
  )
}

export default function Visor3D({
  piezas,
  seleccion = null,
  alFallarWebgl,
  alFallarPieza,
  alRecuperarPieza,
  alSeleccionar,
}: Visor3DProps) {
  const contenedor = useRef<HTMLDivElement | null>(null)
  const escena = useRef<EscenaMontada | null>(null)
  const sincronizacion = useRef<Sincronizacion | null>(null)
  const [vistaActiva, setVistaActiva] = useState<VistaCamaraId>(VISTA_INICIAL)
  // El perfil se decide una sola vez al abrir: cambiar de calidad en caliente
  // recrearía el contexto WebGL y el usuario perdería su encuadre.
  const [calidad] = useState(ajustesDelDispositivo)
  // Medición local del visor: solo con `?fps=1` y sin enviar nada.
  const [medirFps] = useState(
    () => typeof window !== 'undefined' && fpsActivo(window.location.search),
  )
  const medidorFps = useMemo(
    () => (medirFps ? crearMedidorFps() : null),
    [medirFps],
  )
  const [fpsMedido, setFpsMedido] = useState<number | null>(null)
  const [animaciones, setAnimaciones] = useState(() => calidad.animaciones)
  const [unidades, setUnidades] = useState<ResultadoMontaje | null>(null)
  const [controles, setControles] = useState<EstadoControlesVista>(() =>
    controlesIniciales(calidad.cables),
  )
  const [mensajeCaptura, setMensajeCaptura] = useState<string | null>(null)
  const instruccionesId = useId()
  const firma = firmaPiezas(piezas)
  // Las piezas quedan atadas a la firma que las produjo: el montaje usa el
  // mismo estado que disparó el efecto, aunque el padre entregue una lista
  // nueva con la misma representación (por ejemplo, al llegar la vista previa
  // con los módulos de RAM).
  const piezasDelMontaje = useMemo(() => piezas, [firma])
  // La escena se monta una sola vez; los controles y la selección vigentes se
  // leen por referencia para no reconstruir el visor en cada cambio.
  const controlesRef = useRef(controles)
  const seleccionRef = useRef(seleccion)
  controlesRef.current = controles
  seleccionRef.current = seleccion

  useEffect(() => {
    const nodo = contenedor.current
    if (nodo === null) {
      return
    }
    setVistaActiva(VISTA_INICIAL)
    let montada: EscenaMontada
    try {
      montada = montarEscena(nodo, alFallarWebgl, alSeleccionar, calidad, medidorFps)
    } catch {
      // Fallo real de WebGL al crear el renderizador: se retira el lienzo a
      // medias y el contenedor muestra el aviso autorizado, sin reintento.
      nodo.replaceChildren()
      alFallarWebgl()
      return
    }
    montada.configurarControles(controlesRef.current, seleccionRef.current)
    escena.current = montada
    sincronizacion.current = crearSincronizacion({
      escena: {
        retirar: montada.retirarPiezas,
        agregar: montada.agregarPiezas,
        configurarAnimaciones: montada.configurarAnimaciones,
        presentes: montada.presentes,
        enEscena: montada.enEscena,
        resumen: montada.resumen,
        suscribirAsentado: montada.suscribirAsentado,
      },
      cargar: cargarModelo,
      liberar,
    })
    return () => {
      sincronizacion.current?.desmontar()
      sincronizacion.current = null
      montada.desmontar()
      escena.current = null
    }
  }, [alFallarWebgl, alSeleccionar, calidad, medidorFps])

  // La cifra visible se refresca dos veces por segundo: no altera el ciclo del
  // visor y permite leerla durante una medición con el navegador.
  useEffect(() => {
    if (medidorFps === null) {
      return
    }
    const intervalo = window.setInterval(() => {
      setFpsMedido(medidorFps.valor(performance.now()))
    }, 500)
    return () => window.clearInterval(intervalo)
  }, [medidorFps])

  useEffect(() => {
    const sync = sincronizacion.current
    if (sync === null) {
      return
    }
    sync.sincronizar(piezasDelMontaje, animaciones, {
      alFallar: alFallarPieza,
      alRecuperar: alRecuperarPieza,
      alUnidades: setUnidades,
    })
  }, [firma, piezasDelMontaje, animaciones, alFallarPieza, alRecuperarPieza])

  useEffect(() => {
    escena.current?.configurarControles(controles, seleccion ?? null)
  }, [controles, seleccion])

  const irA = (id: VistaCamaraId) => {
    setVistaActiva(id)
    escena.current?.aplicarVista(id)
  }

  const alternar = (control: ControlVista) => {
    setControles((previos) => alternarControl(previos, control))
  }

  const puedeAislar = piezas.some((pieza) => typeof pieza.componenteId === 'number')

  const cambiarVista = (vista: VistaMontaje) => {
    if (vista === 'pieza') {
      const colocadas = escena.current?.seleccionables() ?? []
      const actual = seleccion ?? null
      if (actual === null || !colocadas.includes(actual)) {
        const primera =
          colocadas[0] ??
          piezas.find((pieza) => typeof pieza.componenteId === 'number')?.componenteId
        if (primera === undefined) {
          return
        }
        alSeleccionar(primera)
      }
    }
    setControles((previos) => elegirVistaMontaje(previos, vista))
  }

  const capturar = () => {
    const resultado: ResultadoCaptura =
      escena.current?.capturar() ?? { estado: 'fallo', motivo: 'navegador' }
    if (resultado.estado === 'fallo') {
      setMensajeCaptura(mensajeCapturaFallida(resultado.motivo))
      return
    }
    const enlace = document.createElement('a')
    enlace.href = resultado.dataUrl
    enlace.download = nombreCaptura()
    document.body.appendChild(enlace)
    enlace.click()
    enlace.remove()
    setMensajeCaptura('Captura descargada.')
  }

  return (
    <div>
      {unidades !== null ? (
        <>
          <AvisoUnidades etiqueta="unidades SATA" conteo={unidades.bahias} />
          <AvisoUnidades etiqueta="tarjetas M.2/mSATA" conteo={unidades.tarjetas} />
        </>
      ) : null}
      <p id={instruccionesId} className="sr-only">
        {INSTRUCCIONES_VISOR}
      </p>
      {medidorFps !== null ? (
        <p className="rounded-t-xl border border-b-0 border-outline-variant bg-surface-container-lowest px-gutter-sm py-gutter-xs text-label-sm text-on-surface-variant">
          FPS {fpsMedido === null ? '—' : Math.round(fpsMedido)} · perfil {calidad.nivel} ·
          medición local
        </p>
      ) : null}
      <div
        ref={contenedor}
        {...atributosVisor(instruccionesId)}
        className="h-80 w-full touch-none overflow-hidden rounded-t-xl border border-b-0 border-outline-variant bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:h-96"
      />
      <div className="rounded-b-xl border border-outline-variant bg-surface-container-lowest p-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-xs">
          <label className="inline-flex min-h-11 items-center gap-gutter-xs text-label-sm text-on-surface-variant sm:min-h-9">
            <input
              type="checkbox"
              checked={animaciones}
              onChange={(evento) => setAnimaciones(evento.target.checked)}
              className="size-4 accent-primary"
            />
            Animaciones del montaje
          </label>
          <div role="group" aria-label="Cámaras predefinidas" className="flex flex-wrap gap-gutter-xs">
            {VISTAS_CAMARA.map((vista) => {
              const activa = vista.id === vistaActiva
              return (
                <button
                  key={vista.id}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => irA(vista.id)}
                  className={`inline-flex min-h-11 items-center justify-center rounded-full border px-gutter-sm py-gutter-xs text-label-sm transition-colors duration-150 sm:min-h-9 ${
                    activa
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container'
                  }`}
                >
                  {vista.etiqueta}
                </button>
              )
            })}
          </div>
        </div>
        <PanelControlesVista
          estado={controles}
          puedeAislar={puedeAislar}
          alAlternar={alternar}
          alElegirVista={cambiarVista}
          alCapturar={capturar}
          mensajeCaptura={mensajeCaptura}
        />
      </div>
    </div>
  )
}

/** Aviso de unidades que no caben en la escena; no declara compatibilidad. */
function AvisoUnidades({
  etiqueta,
  conteo,
}: {
  etiqueta: string
  conteo: ConteoRepresentacion
}) {
  const texto = avisoRepresentacion(etiqueta, conteo)
  return texto === null ? null : (
    <p
      role="status"
      className="mb-gutter-sm rounded-xl border border-outline-variant bg-surface-container-low p-gutter-sm text-body-sm text-on-surface-variant"
    >
      {texto}
    </p>
  )
}

/**
 * Identificador de catálogo de la pieza a la que pertenece un objeto tocado.
 * El montaje marca la raíz de cada modelo; se sube por los padres hasta
 * encontrarla. `null` si el impacto fue en una pieza sin datos de catálogo.
 */
function componenteDeObjeto(objeto: THREE.Object3D): number | null {
  let actual: THREE.Object3D | null = objeto
  while (actual !== null) {
    const id = (actual.userData as { visor_componente_id?: unknown })
      .visor_componente_id
    if (typeof id === 'number') return id
    actual = actual.parent
  }
  return null
}

/**
 * Monta la escena persistente: renderizador, cámara, luces y controles.
 *
 * El grupo de montaje se crea vacío y el montaje animado lo va llenando. La
 * caja real se vuelve a medir cada vez que el montaje coloca piezas o asienta
 * una salida: el gabinete puede llegar en un lote posterior y su tamaño es el
 * que manda. Mientras el usuario no haya tocado la cámara se reencuadra la
 * vista actual; si ya la manipuló, se conserva su encuadre.
 */
function montarEscena(
  contenedor: HTMLDivElement,
  alFallarWebgl: () => void,
  alSeleccionar: (componenteId: number | null) => void,
  calidad: AjustesCalidad,
  medidorFps: MedidorFps | null,
): EscenaMontada {
  const escena = new THREE.Scene()
  escena.background = new THREE.Color(0x0e1117)

  const grupo = new THREE.Group()
  escena.add(grupo)

  let caja: CajaEscena = { centro: [0, 0, 0], tamano: [40, 40, 40] }

  const camara = new THREE.PerspectiveCamera(
    ANGULO_VERTICAL,
    1,
    planosCamara(caja).cercano,
    planosCamara(caja).lejano,
  )
  const renderizador = new THREE.WebGLRenderer({
    antialias: calidad.antialias,
    powerPreference: calidad.nivel === 'baja' ? 'low-power' : 'high-performance',
  })
  renderizador.setPixelRatio(Math.min(window.devicePixelRatio || 1, calidad.pixelRatio))
  renderizador.shadowMap.enabled = calidad.sombras
  renderizador.toneMapping = THREE.ACESFilmicToneMapping
  renderizador.toneMappingExposure = 1.05
  renderizador.domElement.className = 'block size-full'
  contenedor.appendChild(renderizador.domElement)
  // Fuera de pantalla no se dibuja: las actualizaciones se guardan para un solo
  // cuadro al volver. El ciclo además suelta su RAF mientras está pausado.
  let pausado = false
  let dibujoPendiente = false

  // Tocar una pieza muestra la explicación del validador. El arrastre de la
  // órbita no selecciona: se exige un desplazamiento corto entre pulsar y
  // soltar. El visor solo informa qué pieza se tocó; la explicación la arma la
  // capa de compatibilidad con el informe de la API.
  const raycaster = new THREE.Raycaster()
  const puntero = new THREE.Vector2()
  let inicioPuntero: { x: number; y: number } | null = null
  // Base local de la selección: adopta solo lo que el contenedor acepta, para
  // que el teclado y el puntero partan de la pieza realmente visible. El modo
  // vigente decide si tocar el fondo o Escape puede limpiar.
  const seleccionVisor = crearSeleccionVisor()
  let modoVista: VistaMontaje = CONTROLES_INICIALES.vista
  const avisarSeleccion = (propuesta: PropuestaSeleccion) => {
    if (propuesta.avisar) {
      alSeleccionar(propuesta.seleccion)
    }
  }
  const alBajarPuntero = (evento: PointerEvent) => {
    // Tocar el lienzo mueve el foco al contenedor para que las flechas
    // funcionen sin pedir al usuario que tabule de nuevo.
    contenedor.focus({ preventScroll: true })
    inicioPuntero = { x: evento.clientX, y: evento.clientY }
  }
  const alSoltarPuntero = (evento: PointerEvent) => {
    const inicio = inicioPuntero
    inicioPuntero = null
    if (inicio === null) return
    if (Math.hypot(evento.clientX - inicio.x, evento.clientY - inicio.y) > 8) {
      return
    }
    const rect = renderizador.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    puntero.set(
      ((evento.clientX - rect.left) / rect.width) * 2 - 1,
      -((evento.clientY - rect.top) / rect.height) * 2 + 1,
    )
    raycaster.setFromCamera(puntero, camara)
    const impactos = raycaster.intersectObject(grupo, true)
    let componenteId: number | null = null
    for (const impacto of impactos) {
      if (!esImpactoSeleccionable(impacto.object)) continue
      componenteId = componenteDeObjeto(impacto.object)
      if (componenteId !== null) break
    }
    avisarSeleccion(seleccionVisor.proponer(modoVista, componenteId))
  }
  renderizador.domElement.addEventListener('pointerdown', alBajarPuntero)
  renderizador.domElement.addEventListener('pointerup', alSoltarPuntero)

  // Selección por teclado: las flechas recorren las piezas colocadas, Inicio y
  // Fin saltan a los extremos y Escape quita la selección. Tab y las demás
  // teclas no se consumen. Solo informa el componente; no evalúa nada.
  const alTeclear = (evento: KeyboardEvent) => {
    const accion = accionTeclado(evento.key)
    if (accion === null) return
    evento.preventDefault()
    // Repetir la misma pieza no informa al contenedor y una deselección
    // rechazada conserva la base visible (pieza sola).
    avisarSeleccion(
      seleccionVisor.teclear(modoVista, montaje.seleccionables(), accion),
    )
  }
  contenedor.addEventListener('keydown', alTeclear)

  // La pérdida del contexto es un fallo real de WebGL, no de una pieza: no se
  // intenta reconstruir la escena y se informa «Visor 3D no disponible».
  const alPerderContexto = (evento: Event) => {
    evento.preventDefault()
    alFallarWebgl()
  }
  renderizador.domElement.addEventListener('webglcontextlost', alPerderContexto)

  // Entorno de estudio para los materiales metálicos: sin él, el acero y la
  // malla del frente reflejan negro y la vista frontal queda apagada. En
  // calidad baja se omite: el PMREM es caro de crear y en un móvil no compensa.
  // El target se conserva: es el dueño de la textura y se libera completo al
  // desmontar (la textura sola dejaría el render target sin liberar).
  let entorno: EntornoEstudio | null = null
  if (calidad.entorno) {
    entorno = crearEntornoEstudio(() => new THREE.PMREMGenerator(renderizador))
    escena.environment = entorno.textura
    escena.environmentIntensity = 0.1
  }

  // Luz general + clave + relleno. El frente (+X) y el vidrio (+Z) llevan luz
  // propia para que la vista frontal no quede oscura como en el prototipo.
  const radioInicial = radioCaja(caja)
  escena.add(new THREE.AmbientLight(0xffffff, 0.35))
  escena.add(new THREE.HemisphereLight(0xd8e6ff, 0x1b1f26, 1.4))
  const luzClave = new THREE.DirectionalLight(0xffffff, 2.8)
  luzClave.name = 'luz_clave'
  luzClave.position.set(radioInicial * 1.3, radioInicial * 1.7, radioInicial * 1.1)
  escena.add(luzClave)
  const luzRelleno = new THREE.DirectionalLight(0x9dc0ff, 1.4)
  luzRelleno.name = 'luz_relleno'
  luzRelleno.position.set(-radioInicial * 1.6, radioInicial * 0.5, -radioInicial * 1.2)
  escena.add(luzRelleno)
  const luzFrontal = new THREE.DirectionalLight(0xffffff, 8)
  luzFrontal.name = 'luz_frontal'
  luzFrontal.position.set(radioInicial * 2.4, radioInicial * 0.5, radioInicial * 0.2)
  escena.add(luzFrontal)
  const luzVidrio = new THREE.DirectionalLight(0xffffff, 1.5)
  luzVidrio.name = 'luz_vidrio'
  luzVidrio.position.set(radioInicial * 0.6, radioInicial * 0.7, radioInicial * 2.2)
  escena.add(luzVidrio)
  const luzInterior = new THREE.PointLight(0xffe6c4, radioInicial * 12, radioInicial * 5)
  luzInterior.name = 'luz_interior'
  luzInterior.position.set(0, radioInicial * 0.1, 0)
  escena.add(luzInterior)

  let limites = limitesOrbita(caja)
  const controles = new OrbitControls(camara, renderizador.domElement)
  controles.enableDamping = true
  controles.dampingFactor = 0.09
  controles.enablePan = false
  controles.rotateSpeed = 0.7
  controles.zoomSpeed = 0.8
  controles.autoRotateSpeed = 0.8
  controles.minDistance = limites.distanciaMinima
  controles.maxDistance = limites.distanciaMaxima
  controles.minPolarAngle = limites.anguloPolarMinimo
  controles.maxPolarAngle = limites.anguloPolarMaximo

  // La distancia mínima de OrbitControls es escalar; esta comprobación impide
  // entrar en la caja (caras y esquinas) desde cualquier dirección y objetivo.
  let margen = margenCamara(caja)
  const mantenerFueraDeLaCaja = (): boolean => {
    const objetivo: readonly [number, number, number] = [
      controles.target.x,
      controles.target.y,
      controles.target.z,
    ]
    const segura = mantenerCamaraFuera(
      caja,
      objetivo,
      camara.position.toArray() as [number, number, number],
      margen,
    )
    const cambio = segura.some(
      (valor, eje) => Math.abs(valor - camara.position.getComponent(eje)) > 1e-9,
    )
    if (cambio) camara.position.set(...segura)
    return cambio
  }

  const actualizarLienzo = () => {
    const ancho = Math.max(contenedor.clientWidth, 1)
    const alto = Math.max(contenedor.clientHeight, 1)
    renderizador.setSize(ancho, alto, false)
    camara.aspect = ancho / alto
    camara.updateProjectionMatrix()
  }

  const renderizar = () => {
    actualizarLienzo()
    renderizador.render(escena, camara)
    medidorFps?.registrar(performance.now())
  }

  const dibujar = () => {
    if (pausado) {
      dibujoPendiente = true
      return
    }
    renderizar()
  }

  // El `change` que nace de un `update()` pedido por el propio visor (ciclo,
  // vistas o sincronización de controles) no dibuja aquí: el llamador dibuja
  // una sola vez después. Los cambios del usuario (arrastre, rueda) siguen
  // dibujando al instante. `update(dt)` recibe el delta en segundos del ciclo
  // (three 0.187): el giro automático avanza por tiempo y no por cuadro. Las
  // actualizaciones sueltas (vistas, sincronización) pasan 0 para no adelantar
  // el giro fuera del ciclo.
  let actualizandoControles = false
  const actualizarOrbita = (dt = 0): boolean => {
    actualizandoControles = true
    try {
      return controles.update(dt)
    } finally {
      actualizandoControles = false
    }
  }

  // Las vistas de conjunto se reajustan al cambiar el tamaño del lienzo: sin
  // esto, un contenedor estrecho recorta el gabinete aunque la cámara no se
  // mueva. Si el usuario ya orbitó o hizo zoom, se conserva su encuadre y solo
  // se aleja si la caja se recorta; si no lo tocó, se vuelve al encuadre exacto
  // del nuevo aspecto. Las vistas por zona mantienen su distancia.
  let vistaActual: VistaCamaraId = VISTA_INICIAL
  let interactuado = false
  const alEmpezar = () => {
    interactuado = true
  }
  controles.addEventListener('start', alEmpezar)

  const aplicarVista = (id: VistaCamaraId) => {
    actualizarLienzo()
    const vista = vistaCamara(id, caja, camara.aspect)
    camara.position.set(...vista.posicion)
    controles.target.set(...vista.objetivo)
    vistaActual = id
    interactuado = false
    actualizarOrbita()
    mantenerFueraDeLaCaja()
    dibujar()
  }

  const alRedimensionar = () => {
    actualizarLienzo()
    if (esVistaConjunto(vistaActual)) {
      if (interactuado) {
        const objetivo: readonly [number, number, number] = [
          controles.target.x,
          controles.target.y,
          controles.target.z,
        ]
        const ajustada = ajustarEncuadre(
          caja,
          objetivo,
          camara.position.toArray() as [number, number, number],
          camara.aspect,
        )
        camara.position.set(...ajustada)
      } else {
        const vista = vistaCamara(vistaActual, caja, camara.aspect)
        camara.position.set(...vista.posicion)
        controles.target.set(...vista.objetivo)
      }
      actualizarOrbita()
      mantenerFueraDeLaCaja()
    }
    dibujar()
  }

  /**
   * Reencuadra la escena cuando cambia su caja real.
   *
   * Se llama al colocar piezas y al asentar una salida. Sin manipulación del
   * usuario se aplica la vista actual al tamaño nuevo; si ya orbitó o hizo
   * zoom, la cámara solo se aleja cuando la caja nueva no entra en cuadro y su
   * giro y objetivo se conservan. Planos de recorte, margen y límites de la
   * órbita se recalculan siempre, aunque la cámara no se mueva.
   */
  const actualizarCaja = () => {
    const nueva = centrarEnOrigen(grupo, !interactuado)
    if (mismaCaja(caja, nueva)) {
      return
    }
    caja = nueva
    const planos = planosCamara(caja)
    camara.near = planos.cercano
    camara.far = planos.lejano
    camara.updateProjectionMatrix()
    limites = limitesOrbita(caja)
    controles.minDistance = limites.distanciaMinima
    controles.maxDistance = limites.distanciaMaxima
    controles.minPolarAngle = limites.anguloPolarMinimo
    controles.maxPolarAngle = limites.anguloPolarMaximo
    margen = margenCamara(caja)
    if (!interactuado) {
      aplicarVista(vistaActual)
      return
    }
    const encuadre = encuadreTrasCambio(
      caja,
      vistaActual,
      camara.aspect,
      [controles.target.x, controles.target.y, controles.target.z],
      camara.position.toArray() as [number, number, number],
      true,
    )
    camara.position.set(...encuadre.posicion)
    controles.target.set(...encuadre.objetivo)
    actualizarOrbita()
    mantenerFueraDeLaCaja()
    dibujar()
  }

  const montaje: MontajeAnimado = crearMontajeAnimado({
    grupo,
    liberar,
    // Los cables se construyen bajo demanda según el interruptor: el perfil de
    // calidad solo decide si vienen encendidos al abrir. Así un móvil puede
    // activarlos sin recrear el contexto WebGL.
    construirCables: (cargados) => construirCablesMontaje(cargados),
    alColocar: actualizarCaja,
    alAsentar: actualizarCaja,
  })

  aplicarVista(VISTA_INICIAL)
  // Los cambios que nacen de un `update()` programático ya llegan suprimidos
  // (el llamador dibuja una vez); el resto es interacción del usuario.
  const alCambiar = () => {
    mantenerFueraDeLaCaja()
    if (actualizandoControles) return
    dibujar()
  }
  controles.addEventListener('change', alCambiar)

  const observador =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(alRedimensionar)
  observador?.observe(contenedor)
  window.addEventListener('resize', alRedimensionar)

  // La amortiguación de la órbita y el montaje animado necesitan actualizaciones
  // seguidas; solo se redibuja cuando algo cambió. En calidad baja el tope de
  // cuadros evita gastar el doble de CPU en el mismo movimiento.
  const ciclo = iniciarCicloVisor({
    pedirCuadro: (siguiente) => window.requestAnimationFrame(siguiente),
    cancelarCuadro: (identificador) => window.cancelAnimationFrame(identificador),
    ahora: () => performance.now(),
    animarMontaje: (dt) => montaje.actualizar(dt),
    actualizarControles: actualizarOrbita,
    mantenerFuera: mantenerFueraDeLaCaja,
    dibujar,
    limiteFps: calidad.limiteFps,
  })

  // Pestaña oculta o visor fuera de pantalla: se suelta el RAF y no se dibuja.
  // Cualquier cambio pendiente se resume en un cuadro al volver.
  const dejarDeObservarVisibilidad = controlarVisibilidad(
    {
      oculto: () => document.visibilityState === 'hidden',
      observarPantalla: (elemento, aviso) => {
        if (typeof IntersectionObserver === 'undefined') {
          return () => {}
        }
        const observadorPantalla = new IntersectionObserver((entradas) => {
          const ultima = entradas[entradas.length - 1]
          if (ultima !== undefined) aviso(ultima.isIntersecting)
        })
        observadorPantalla.observe(elemento)
        return () => observadorPantalla.disconnect()
      },
      alCambiarDocumento: (aviso) => {
        document.addEventListener('visibilitychange', aviso)
        return () => document.removeEventListener('visibilitychange', aviso)
      },
    },
    contenedor,
    (nuevoPausado) => {
      pausado = nuevoPausado
      if (pausado) {
        ciclo.pausar()
        return
      }
      ciclo.reanudar()
      if (dibujoPendiente) {
        dibujoPendiente = false
        dibujar()
      }
    },
  )

  return {
    aplicarVista,
    configurarAnimaciones: (activas) => {
      montaje.configurarAnimaciones(activas)
      dibujar()
    },
    configurarControles: (estado, seleccion) => {
      montaje.aplicarControles(estado, seleccion)
      // La selección externa (inicial o cambiada en el contenedor) es también
      // la base del teclado. Se sincroniza sin avisar de vuelta, así aplicar
      // controles no dispara un ciclo. Al teclear se valida contra las piezas
      // vigentes: una pieza retirada no queda como punto de partida.
      modoVista = estado.vista
      seleccionVisor.sincronizar(seleccion)
      controles.autoRotate = estado.giroAutomatico
      actualizarOrbita()
      mantenerFueraDeLaCaja()
      dibujar()
    },
    capturar: () => {
      const ancho = renderizador.domElement.width
      const alto = renderizador.domElement.height
      const motivo = motivoCaptura(pausado, ancho, alto)
      if (motivo !== null) {
        return { estado: 'fallo', motivo }
      }
      renderizar()
      try {
        return {
          estado: 'lista',
          dataUrl: renderizador.domElement.toDataURL('image/png'),
        }
      } catch {
        return { estado: 'fallo', motivo: 'navegador' }
      }
    },
    agregarPiezas: (cargados) => {
      montaje.agregar(cargados)
      dibujar()
    },
    retirarPiezas: (objetivo) => {
      montaje.retirar(objetivo)
      dibujar()
    },
    presentes: () => montaje.presentes(),
    enEscena: () => montaje.enEscena(),
    resumen: (objetivo) => montaje.resumen(objetivo),
    seleccionables: () => montaje.seleccionables(),
    suscribirAsentado: (oyente) => montaje.suscribirAsentado(oyente),
    desmontar: () => {
      dejarDeObservarVisibilidad()
      ciclo.cancelar()
      observador?.disconnect()
      window.removeEventListener('resize', alRedimensionar)
      controles.removeEventListener('change', alCambiar)
      controles.removeEventListener('start', alEmpezar)
      controles.dispose()
      montaje.desmontar()
      escena.environment = null
      entorno?.liberar()
      renderizador.domElement.removeEventListener('webglcontextlost', alPerderContexto)
      renderizador.domElement.removeEventListener('pointerdown', alBajarPuntero)
      renderizador.domElement.removeEventListener('pointerup', alSoltarPuntero)
      contenedor.removeEventListener('keydown', alTeclear)
      renderizador.dispose()
      renderizador.domElement.remove()
    },
  }
}

/**
 * Centra la escena en el origen y devuelve su caja real.
 *
 * Sin geometría devuelve un volumen neutro para que la escena vacía no rompa la
 * cámara. Con `centrar` en `false` solo se mide: no se mueve el grupo, porque
 * el usuario ya manipuló la cámara y no se quiere desplazar la escena bajo su
 * encuadre.
 */
function centrarEnOrigen(modelo: THREE.Object3D, centrar = true): CajaEscena {
  if (modelo.children.length === 0) {
    return { centro: [0, 0, 0], tamano: [40, 40, 40] }
  }
  modelo.updateMatrixWorld(true)
  const inicial = new THREE.Box3().setFromObject(modelo)
  if (!centrar) {
    const medio = inicial.getCenter(new THREE.Vector3())
    const tamano = inicial.getSize(new THREE.Vector3())
    return {
      centro: [medio.x, medio.y, medio.z],
      tamano: [tamano.x, tamano.y, tamano.z],
    }
  }
  const centro = inicial.getCenter(new THREE.Vector3())
  modelo.position.sub(centro)
  modelo.updateMatrixWorld(true)
  const centrada = new THREE.Box3().setFromObject(modelo)
  const tamano = centrada.getSize(new THREE.Vector3())
  return {
    centro: [0, 0, 0],
    tamano: [tamano.x, tamano.y, tamano.z],
  }
}

/**
 * Libera geometrías y materiales del modelo al desmontar. Las texturas se
 * conservan a propósito: el paquete de modelos las comparte en caché entre
 * cargas y liberarlas dejaría invisible la siguiente apertura del visor.
 * También incluye los contornos de compatibilidad, que no son mallas.
 */
function liberar(objeto: THREE.Object3D) {
  objeto.traverse((nodo) => {
    const conGeometria = nodo as THREE.Mesh & THREE.LineSegments
    if (conGeometria.isMesh !== true && conGeometria.isLineSegments !== true) {
      return
    }
    conGeometria.geometry.dispose()
    const materiales = Array.isArray(conGeometria.material)
      ? conGeometria.material
      : [conGeometria.material]
    for (const material of materiales) {
      material.dispose()
    }
  })
}
