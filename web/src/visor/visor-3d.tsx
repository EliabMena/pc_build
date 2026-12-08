/**
 * Renderizador del visor 3D (specs 4.1, 4.2 y 4.3).
 *
 * Este módulo importa `three` y el paquete de modelos: solo entra en el bundle
 * del cliente porque `visor.tsx` lo carga con `lazy` después del montaje.
 *
 * La escena base (4.2) muestra el gabinete centrado, con iluminación que deja
 * ver el interior y el frente, cámara orbital con límites y cámaras
 * predefinidas. En 4.3 cada pieza de la configuración se monta sobre los
 * anclajes del paquete: placa, CPU, GPU, ranuras de RAM, fuente, cooler y
 * almacenamiento. Los anclajes se resuelven en coordenadas del grupo de montaje
 * (no en las locales del modelo), así una placa trasladada, girada o escalada
 * mantiene sus piezas en su sitio. El visor no decide compatibilidad ni consume
 * datos de piezas: solo dibuja lo que el armador le entrega y lo que el modelo
 * expone.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { colocarEnAnclaje, puntoDeModeloEnEspacio } from './anclajes'
import { cargarModelos, type ModeloCargado } from './carga'
import { firmaPiezas, nombreAnclaRam, type PiezaEnVisor } from './configuracion'
import { cargarModelo } from './registro'
import {
  ANGULO_VERTICAL,
  VISTAS_CAMARA,
  VISTA_INICIAL,
  ajustarEncuadre,
  esVistaConjunto,
  limitesOrbita,
  mantenerCamaraFuera,
  margenCamara,
  planosCamara,
  radioCaja,
  vistaCamara,
  type CajaEscena,
  type VistaCamaraId,
} from './escena'

interface Visor3DProps {
  piezas: readonly PiezaEnVisor[]
  /** Avisa al contenedor que el visor 3D no está disponible. */
  alFallar: () => void
}

/** Controles que el componente expone a los botones de cámara. */
interface EscenaMontada {
  aplicarVista: (id: VistaCamaraId) => void
  desmontar: () => void
}

/**
 * Anclajes de respaldo, en coordenadas del gabinete. Se usan solo si falta la
 * placa madre o el paquete no expone el anclaje; así ninguna pieza elegida
 * queda fuera de la escena. Son posiciones de montaje, no datos de piezas.
 */
const ANCLAJES_POR_DEFECTO = {
  cpu: [-1.5, 8.5, 0.42] as const,
  gpu: [-2.6, 8.9, 0.735] as const,
  ram: (ranura: number): readonly [number, number, number] => [4.3 + ranura * 1.2, 8.5, 0.365],
  psu: [-4.75, -19.8, 7.9] as const,
}

/** Cara superior de la placa, donde se apoyan las tarjetas M.2. */
const SUPERFICIE_PLACA = 0.09

/** Techo de la cubierta de la fuente, donde apoyan las unidades de 2.5"/3.5". */
const SUPERFICIE_BAHIA = -15.4

/** Posiciones de las ranuras M.2 sobre la placa (x, y). */
const RANURAS_M2: readonly (readonly [number, number])[] = [
  [-0.3, -3.2],
  [-0.3, 2.9],
  [-0.3, -9.0],
  [-0.3, -13.0],
]

/** Posiciones de las bahías de 2.5"/3.5" sobre la cubierta de la fuente (x, z). */
const BAHIAS_SATA: readonly (readonly [number, number])[] = [
  [21.5, 6.5],
  [13.5, 6.5],
  [21.5, 14.0],
  [13.5, 14.0],
]

/** Giro de los módulos de RAM: largo en Y, altura en Z, grosor en X. */
const BASE_RAM = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0),
  ),
)

export default function Visor3D({ piezas, alFallar }: Visor3DProps) {
  const contenedor = useRef<HTMLDivElement | null>(null)
  const escena = useRef<EscenaMontada | null>(null)
  const [vistaActiva, setVistaActiva] = useState<VistaCamaraId>(VISTA_INICIAL)
  const firma = firmaPiezas(piezas)
  // Las piezas quedan atadas a la firma que las produjo: el montaje usa el
  // mismo estado que disparó el efecto, aunque el padre entregue una lista
  // nueva con la misma representación (por ejemplo, al llegar la vista previa
  // con los módulos de RAM).
  const piezasDelMontaje = useMemo(() => piezas, [firma])

  useEffect(() => {
    const nodo = contenedor.current
    if (nodo === null) {
      return
    }
    setVistaActiva(VISTA_INICIAL)

    const carga = cargarModelos({
      piezas: piezasDelMontaje,
      cargar: cargarModelo,
      liberar,
      montar: (cargados) => {
        escena.current = montarEscena(nodo, cargados)
      },
      alFallar,
    })

    return () => {
      carga.cancelar()
      escena.current?.desmontar()
      escena.current = null
    }
  }, [firma, piezasDelMontaje, alFallar])

  const irA = (id: VistaCamaraId) => {
    setVistaActiva(id)
    escena.current?.aplicarVista(id)
  }

  return (
    <div>
      <div
        ref={contenedor}
        role="img"
        aria-label="Vista 3D de la configuración"
        className="h-80 w-full touch-none overflow-hidden rounded-t-xl border border-b-0 border-outline-variant bg-surface-container-low sm:h-96"
      />
      <div
        role="group"
        aria-label="Cámaras predefinidas"
        className="flex flex-wrap gap-gutter-xs rounded-b-xl border border-outline-variant bg-surface-container-lowest p-gutter-sm"
      >
        {VISTAS_CAMARA.map((vista) => {
          const activa = vista.id === vistaActiva
          return (
            <button
              key={vista.id}
              type="button"
              aria-pressed={activa}
              onClick={() => irA(vista.id)}
              className={`inline-flex min-h-9 items-center justify-center rounded-full border px-gutter-sm py-gutter-xs text-label-sm transition-colors duration-150 ${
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
  )
}

/** Monta gabinete y piezas en una sola escena y devuelve sus controles. */
function montarEscena(contenedor: HTMLDivElement, cargados: readonly ModeloCargado[]): EscenaMontada {
  const escena = new THREE.Scene()
  escena.background = new THREE.Color(0x0e1117)

  const grupo = new THREE.Group()
  const gabinete = cargados.find((cargado) => cargado.pieza.anclaje.tipo === 'gabinete')
  const placa = cargados.find((cargado) => cargado.pieza.anclaje.tipo === 'placa')
  if (gabinete !== undefined) grupo.add(gabinete.modelo)
  if (placa !== undefined) grupo.add(placa.modelo)

  const anclaFuente = (): readonly [number, number, number] => {
    const anclajes = (gabinete?.modelo.userData as { anchors?: { psu?: number[] } } | undefined)
      ?.anchors
    const psu = anclajes?.psu
    const punto =
      psu !== undefined && psu.length === 3
        ? puntoDeModeloEnEspacio(
            gabinete?.modelo,
            [psu[0] ?? 0, psu[1] ?? 0, psu[2] ?? 0],
            grupo,
          )
        : null
    return punto === null
      ? ANCLAJES_POR_DEFECTO.psu
      : [punto.x, punto.y, punto.z]
  }

  for (const cargado of cargados) {
    if (cargado.pieza.anclaje.tipo === 'gabinete' || cargado.pieza.anclaje.tipo === 'placa') {
      continue
    }
    const anclaje = cargado.pieza.anclaje
    const modelo = cargado.modelo
    switch (anclaje.tipo) {
      case 'cpu': {
        const esCooler = cargado.pieza.categoria === 'cooler'
        const desplazamiento: readonly [number, number, number] = [0, 0, esCooler ? 0.4 : 0]
        if (!colocarEnAnclaje(modelo, placa?.modelo, 'anchor_cpu', grupo, desplazamiento)) {
          const base = ANCLAJES_POR_DEFECTO.cpu
          modelo.position.set(base[0], base[1], base[2] + (esCooler ? 0.4 : 0))
        }
        break
      }
      case 'gpu': {
        if (!colocarEnAnclaje(modelo, placa?.modelo, 'anchor_gpu', grupo, [0, 0, -0.55])) {
          const base = ANCLAJES_POR_DEFECTO.gpu
          modelo.position.set(base[0], base[1], base[2] - 0.55)
        }
        break
      }
      case 'ram': {
        const nombre = nombreAnclaRam(anclaje.ranura)
        const colocado = colocarEnAnclaje(
          modelo,
          placa?.modelo,
          nombre,
          grupo,
          [0, 0, -0.62],
          BASE_RAM,
        )
        if (!colocado) {
          const base = ANCLAJES_POR_DEFECTO.ram(anclaje.ranura)
          modelo.quaternion.copy(BASE_RAM)
          modelo.position.set(base[0], base[1], base[2] - 0.62)
        }
        break
      }
      case 'fuente': {
        const base = anclaFuente()
        modelo.position.set(base[0], base[1], base[2])
        break
      }
      case 'm2': {
        const [x, y] = RANURAS_M2[anclaje.indice % RANURAS_M2.length] ?? RANURAS_M2[0]!
        const alto = Math.floor(anclaje.indice / RANURAS_M2.length)
        modelo.updateMatrixWorld(true)
        const caja = new THREE.Box3().setFromObject(modelo)
        modelo.position.set(x, y, SUPERFICIE_PLACA - caja.min.z + alto * 0.4)
        break
      }
      case 'sata': {
        const [x, z] = BAHIAS_SATA[anclaje.indice % BAHIAS_SATA.length] ?? BAHIAS_SATA[0]!
        const alto = Math.floor(anclaje.indice / BAHIAS_SATA.length)
        modelo.updateMatrixWorld(true)
        const caja = new THREE.Box3().setFromObject(modelo)
        modelo.position.set(x, SUPERFICIE_BAHIA - caja.min.y + alto * 1.4, z)
        break
      }
    }
    grupo.add(modelo)
  }

  const caja = centrarEnOrigen(grupo)
  escena.add(grupo)

  const radio = radioCaja(caja)
  const planos = planosCamara(caja)

  const camara = new THREE.PerspectiveCamera(ANGULO_VERTICAL, 1, planos.cercano, planos.lejano)
  const renderizador = new THREE.WebGLRenderer({ antialias: true })
  renderizador.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderizador.toneMapping = THREE.ACESFilmicToneMapping
  renderizador.toneMappingExposure = 1.05
  renderizador.domElement.className = 'block size-full'
  contenedor.appendChild(renderizador.domElement)

  // Entorno de estudio para los materiales metálicos: sin él, el acero y la
  // malla del frente reflejan negro y la vista frontal queda apagada.
  const generadorEntorno = new THREE.PMREMGenerator(renderizador)
  const entorno = generadorEntorno.fromScene(new RoomEnvironment(), 0.04)
  escena.environment = entorno.texture
  escena.environmentIntensity = 0.1
  generadorEntorno.dispose()

  // Luz general + clave + relleno. El frente (+X) y el vidrio (+Z) llevan luz
  // propia para que la vista frontal no quede oscura como en el prototipo.
  escena.add(new THREE.AmbientLight(0xffffff, 0.35))
  escena.add(new THREE.HemisphereLight(0xd8e6ff, 0x1b1f26, 1.4))
  const luzClave = new THREE.DirectionalLight(0xffffff, 2.8)
  luzClave.name = 'luz_clave'
  luzClave.position.set(radio * 1.3, radio * 1.7, radio * 1.1)
  escena.add(luzClave)
  const luzRelleno = new THREE.DirectionalLight(0x9dc0ff, 1.4)
  luzRelleno.name = 'luz_relleno'
  luzRelleno.position.set(-radio * 1.6, radio * 0.5, -radio * 1.2)
  escena.add(luzRelleno)
  const luzFrontal = new THREE.DirectionalLight(0xffffff, 8)
  luzFrontal.name = 'luz_frontal'
  luzFrontal.position.set(radio * 2.4, radio * 0.5, radio * 0.2)
  escena.add(luzFrontal)
  const luzVidrio = new THREE.DirectionalLight(0xffffff, 1.5)
  luzVidrio.name = 'luz_vidrio'
  luzVidrio.position.set(radio * 0.6, radio * 0.7, radio * 2.2)
  escena.add(luzVidrio)
  const luzInterior = new THREE.PointLight(0xffe6c4, radio * 12, radio * 5)
  luzInterior.name = 'luz_interior'
  luzInterior.position.set(0, radio * 0.1, 0)
  escena.add(luzInterior)

  const limites = limitesOrbita(caja)
  const controles = new OrbitControls(camara, renderizador.domElement)
  controles.enableDamping = true
  controles.dampingFactor = 0.09
  controles.enablePan = false
  controles.rotateSpeed = 0.7
  controles.zoomSpeed = 0.8
  controles.minDistance = limites.distanciaMinima
  controles.maxDistance = limites.distanciaMaxima
  controles.minPolarAngle = limites.anguloPolarMinimo
  controles.maxPolarAngle = limites.anguloPolarMaximo

  // La distancia mínima de OrbitControls es escalar; esta comprobación impide
  // entrar en la caja (caras y esquinas) desde cualquier dirección y objetivo.
  const margen = margenCamara(caja)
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

  const dibujar = () => {
    actualizarLienzo()
    renderizador.render(escena, camara)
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
      controles.update()
      mantenerFueraDeLaCaja()
    }
    renderizador.render(escena, camara)
  }

  const aplicarVista = (id: VistaCamaraId) => {
    actualizarLienzo()
    const vista = vistaCamara(id, caja, camara.aspect)
    camara.position.set(...vista.posicion)
    controles.target.set(...vista.objetivo)
    vistaActual = id
    interactuado = false
    controles.update()
    mantenerFueraDeLaCaja()
    renderizador.render(escena, camara)
  }

  aplicarVista(VISTA_INICIAL)
  const alCambiar = () => {
    mantenerFueraDeLaCaja()
    dibujar()
  }
  controles.addEventListener('change', alCambiar)

  const observador =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(alRedimensionar)
  observador?.observe(contenedor)
  window.addEventListener('resize', alRedimensionar)

  // La amortiguación de la órbita necesita actualizaciones seguidas; solo se
  // redibuja cuando los controles avisan de un cambio.
  let animacion = 0
  const ciclo = () => {
    animacion = window.requestAnimationFrame(ciclo)
    controles.update()
    if (mantenerFueraDeLaCaja()) {
      dibujar()
    }
  }
  animacion = window.requestAnimationFrame(ciclo)

  return {
    aplicarVista,
    desmontar: () => {
      window.cancelAnimationFrame(animacion)
      observador?.disconnect()
      window.removeEventListener('resize', alRedimensionar)
      controles.removeEventListener('change', alCambiar)
      controles.removeEventListener('start', alEmpezar)
      controles.dispose()
      escena.environment = null
      entorno.dispose()
      renderizador.dispose()
      renderizador.domElement.remove()
      liberar(grupo)
    },
  }
}

/** Centra la escena en el origen y devuelve su caja ya centrada. */
function centrarEnOrigen(modelo: THREE.Object3D): CajaEscena {
  // Configuración vacía: sin geometría no hay caja que calcular. Se devuelve un
  // volumen de encuadre neutro para que la escena vacía no rompa la cámara.
  if (modelo.children.length === 0) {
    return { centro: [0, 0, 0], tamano: [40, 40, 40] }
  }
  modelo.updateMatrixWorld(true)
  const inicial = new THREE.Box3().setFromObject(modelo)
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
 */
function liberar(objeto: THREE.Object3D) {
  objeto.traverse((nodo) => {
    const malla = nodo as THREE.Mesh
    if (malla.isMesh !== true) {
      return
    }
    malla.geometry.dispose()
    const materiales = Array.isArray(malla.material) ? malla.material : [malla.material]
    for (const material of materiales) {
      material.dispose()
    }
  })
}
