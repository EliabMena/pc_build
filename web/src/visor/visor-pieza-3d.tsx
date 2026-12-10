/**
 * Renderizador del modelo 3D individual de una pieza.
 *
 * Solo entra en el bundle del cliente: `visor-pieza.tsx` lo carga con `lazy`.
 * Reutiliza la geometría de cámara y la calidad del visor del armador, pero
 * monta una sola pieza sin anclajes ni configuración: la centra, la encuadra y
 * permite orbitarla. No decide compatibilidad ni calcula datos de piezas; el
 * modelo sale del `model_key` que publica la API.
 */
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Categoria } from '../lib/categories'
import type { AjustesCalidad } from './calidad-visor'
import { iniciarCicloVisor } from './ciclo-visor'
import { aplicarDimensiones, type MedidasPieza } from './dimensiones'
import { crearEntornoEstudio, type EntornoEstudio } from './entorno-visor'
import { colorFondoVisor, temaDesdeClases } from './fondo-visor'
import {
  ANGULO_VERTICAL,
  limitesOrbita,
  margenCamara,
  mantenerCamaraFuera,
  planosCamara,
  vistaCamara,
  type CajaEscena,
} from './escena'
import { ajustesDelDispositivo } from './perfil-dispositivo'
import { cargarModelo, type ClaveModelo } from './registro'
import { controlarVisibilidad } from './visibilidad-visor'

interface VisorPieza3DProps {
  clave: ClaveModelo
  categoria: Categoria
  medidas?: MedidasPieza
  /** Fallo fatal de WebGL: el contenedor muestra «Visor 3D no disponible». */
  alFallarWebgl: () => void
}

export default function VisorPieza3D({
  clave,
  categoria,
  medidas,
  alFallarWebgl,
}: VisorPieza3DProps) {
  const contenedor = useRef<HTMLDivElement | null>(null)
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'fallo'>('cargando')
  // El perfil se decide una vez: cambiar de calidad en caliente recrearía el
  // contexto WebGL y perdería el encuadre del usuario.
  const [calidad] = useState(ajustesDelDispositivo)

  useEffect(() => {
    const nodo = contenedor.current
    if (nodo === null) {
      return
    }
    setEstado('cargando')
    let desmontar: (() => void) | null = null
    try {
      desmontar = montarVisorPieza({
        contenedor: nodo,
        clave,
        categoria,
        medidas,
        calidad,
        alListo: () => setEstado('listo'),
        alFallarPieza: () => setEstado('fallo'),
        alFallarWebgl,
      })
    } catch {
      // Fallo real de WebGL al crear el renderizador: se retira el lienzo a
      // medias y el contenedor muestra el aviso autorizado, sin reintento.
      nodo.replaceChildren()
      alFallarWebgl()
      return
    }
    return () => {
      desmontar?.()
    }
  }, [clave, categoria, medidas, calidad, alFallarWebgl])

  return (
    <div className="relative">
      <div
        ref={contenedor}
        role="group"
        aria-label="Modelo 3D de la pieza. Arrastra para girar y usa la rueda o el pellizco para acercar."
        className="h-64 w-full touch-none overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:h-80"
      />
      {estado === 'fallo' ? (
        <p
          role="alert"
          className="absolute inset-x-gutter-sm bottom-gutter-sm rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-sm text-body-sm text-on-surface"
        >
          No se pudo cargar el modelo 3D de esta pieza. El resto de la ficha funciona igual.
        </p>
      ) : estado === 'cargando' ? (
        <p
          role="status"
          className="absolute inset-x-gutter-sm bottom-gutter-sm rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-sm text-body-sm text-on-surface-variant"
        >
          Cargando modelo 3D…
        </p>
      ) : null}
    </div>
  )
}

interface EntradaVisorPieza {
  contenedor: HTMLDivElement
  clave: ClaveModelo
  categoria: Categoria
  medidas?: MedidasPieza
  calidad: AjustesCalidad
  alListo: () => void
  alFallarPieza: () => void
  alFallarWebgl: () => void
}

/**
 * Monta una escena mínima con una sola pieza centrada.
 *
 * Devuelve la función de desmontaje. Si el modelo todavía está cargando al
 * desmontar, la respuesta tardía se libera sin tocar la escena. Los errores de
 * carga se informan con `alFallarPieza`; los de WebGL con `alFallarWebgl`.
 */
function montarVisorPieza({
  contenedor,
  clave,
  categoria,
  medidas,
  calidad,
  alListo,
  alFallarPieza,
  alFallarWebgl,
}: EntradaVisorPieza): () => void {
  const escena = new THREE.Scene()
  const grupo = new THREE.Group()
  escena.add(grupo)

  // Fondo según el tema: la variable CSS del contenedor manda y se vuelve a
  // leer si el usuario cambia de tema mientras el visor está abierto.
  const aplicarFondo = () => {
    const tema = temaDesdeClases(document.documentElement.className)
    const css = getComputedStyle(contenedor).getPropertyValue('--surface-container-low')
    escena.background = new THREE.Color(colorFondoVisor(css, tema))
  }
  aplicarFondo()

  let caja: CajaEscena = { centro: [0, 0, 0], tamano: [10, 10, 10] }
  const planos = planosCamara(caja)
  const camara = new THREE.PerspectiveCamera(
    ANGULO_VERTICAL,
    1,
    planos.cercano,
    planos.lejano,
  )
  const renderizador = new THREE.WebGLRenderer({
    antialias: calidad.antialias,
    powerPreference: calidad.nivel === 'baja' ? 'low-power' : 'high-performance',
  })
  renderizador.setPixelRatio(Math.min(window.devicePixelRatio || 1, calidad.pixelRatio))
  renderizador.toneMapping = THREE.ACESFilmicToneMapping
  renderizador.toneMappingExposure = 1.05
  renderizador.domElement.className = 'block size-full'
  contenedor.appendChild(renderizador.domElement)

  let pausado = false
  let dibujoPendiente = false

  const alPerderContexto = (evento: Event) => {
    evento.preventDefault()
    alFallarWebgl()
  }
  renderizador.domElement.addEventListener('webglcontextlost', alPerderContexto)

  // Entorno de estudio para materiales metálicos. En calidad baja se omite.
  let entorno: EntornoEstudio | null = null
  if (calidad.entorno) {
    entorno = crearEntornoEstudio(() => new THREE.PMREMGenerator(renderizador))
    escena.environment = entorno.textura
    escena.environmentIntensity = 0.35
  }

  // Iluminación fija, independiente del tamaño del modelo: las direccionales
  // solo importan por su dirección y dejan ver los dos lados de la pieza.
  escena.add(new THREE.AmbientLight(0xffffff, 0.5))
  escena.add(new THREE.HemisphereLight(0xd8e6ff, 0x1b1f26, 1.3))
  const luzClave = new THREE.DirectionalLight(0xffffff, 2.6)
  luzClave.position.set(12, 18, 10)
  escena.add(luzClave)
  const luzRelleno = new THREE.DirectionalLight(0x9dc0ff, 1.3)
  luzRelleno.position.set(-14, 6, -10)
  escena.add(luzRelleno)
  const luzFrontal = new THREE.DirectionalLight(0xffffff, 2)
  luzFrontal.position.set(18, 5, 4)
  escena.add(luzFrontal)

  let margen = margenCamara(caja)
  const controles = new OrbitControls(camara, renderizador.domElement)
  controles.enableDamping = true
  controles.dampingFactor = 0.09
  controles.enablePan = false
  controles.rotateSpeed = 0.7
  controles.zoomSpeed = 0.8
  const limitesIniciales = limitesOrbita(caja)
  controles.minDistance = limitesIniciales.distanciaMinima
  controles.maxDistance = limitesIniciales.distanciaMaxima
  controles.minPolarAngle = limitesIniciales.anguloPolarMinimo
  controles.maxPolarAngle = limitesIniciales.anguloPolarMaximo

  let interactuado = false
  const alEmpezar = () => {
    interactuado = true
  }
  controles.addEventListener('start', alEmpezar)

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
  }

  const dibujar = () => {
    if (pausado) {
      dibujoPendiente = true
      return
    }
    renderizar()
  }

  const observadorTema =
    typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(() => {
          aplicarFondo()
          dibujar()
        })
  observadorTema?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  })

  let actualizandoControles = false
  const actualizarOrbita = (dt = 0): boolean => {
    actualizandoControles = true
    try {
      return controles.update(dt)
    } finally {
      actualizandoControles = false
    }
  }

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

  const aplicarEncuadre = () => {
    actualizarLienzo()
    const planosActuales = planosCamara(caja)
    camara.near = planosActuales.cercano
    camara.far = planosActuales.lejano
    camara.updateProjectionMatrix()
    const vista = vistaCamara('tres-cuartos', caja, camara.aspect)
    camara.position.set(...vista.posicion)
    controles.target.set(...vista.objetivo)
    const limites = limitesOrbita(caja)
    controles.minDistance = limites.distanciaMinima
    controles.maxDistance = limites.distanciaMaxima
    controles.minPolarAngle = limites.anguloPolarMinimo
    controles.maxPolarAngle = limites.anguloPolarMaximo
    margen = margenCamara(caja)
    actualizarOrbita()
    mantenerFueraDeLaCaja()
    dibujar()
  }

  const alRedimensionar = () => {
    actualizarLienzo()
    if (!interactuado) {
      const vista = vistaCamara('tres-cuartos', caja, camara.aspect)
      camara.position.set(...vista.posicion)
      controles.target.set(...vista.objetivo)
      actualizarOrbita()
    }
    mantenerFueraDeLaCaja()
    dibujar()
  }

  // El `change` del propio ciclo no redibuja aquí: el ciclo ya lo hace. Los
  // cambios del usuario (arrastre, rueda) siguen dibujando al instante.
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

  const ciclo = iniciarCicloVisor({
    pedirCuadro: (siguiente) => window.requestAnimationFrame(siguiente),
    cancelarCuadro: (identificador) => window.cancelAnimationFrame(identificador),
    ahora: () => performance.now(),
    animarMontaje: () => false,
    actualizarControles: actualizarOrbita,
    mantenerFuera: mantenerFueraDeLaCaja,
    dibujar,
    limiteFps: calidad.limiteFps,
  })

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

  let cancelado = false
  void cargarModelo(clave)
    .then((modelo) => {
      if (cancelado) {
        liberarObjeto(modelo)
        return
      }
      aplicarDimensiones(modelo, categoria, medidas)
      grupo.add(modelo)
      caja = medirYCentrar(grupo)
      aplicarEncuadre()
      alListo()
    })
    .catch(() => {
      if (!cancelado) {
        alFallarPieza()
      }
    })

  return () => {
    cancelado = true
    dejarDeObservarVisibilidad()
    ciclo.cancelar()
    observadorTema?.disconnect()
    observador?.disconnect()
    window.removeEventListener('resize', alRedimensionar)
    controles.removeEventListener('change', alCambiar)
    controles.removeEventListener('start', alEmpezar)
    controles.dispose()
    escena.environment = null
    entorno?.liberar()
    liberarObjeto(grupo)
    renderizador.domElement.removeEventListener('webglcontextlost', alPerderContexto)
    renderizador.dispose()
    renderizador.domElement.remove()
  }
}

/**
 * Centra el modelo en el origen y devuelve su caja real.
 *
 * Sin geometría devuelve un volumen neutro para que la cámara no se rompa
 * mientras el modelo carga o si el paquete devolviera un objeto vacío.
 */
function medirYCentrar(grupo: THREE.Group): CajaEscena {
  if (grupo.children.length === 0) {
    return { centro: [0, 0, 0], tamano: [10, 10, 10] }
  }
  grupo.position.set(0, 0, 0)
  grupo.updateMatrixWorld(true)
  const inicial = new THREE.Box3().setFromObject(grupo)
  const centro = inicial.getCenter(new THREE.Vector3())
  grupo.position.sub(centro)
  grupo.updateMatrixWorld(true)
  const centrada = new THREE.Box3().setFromObject(grupo)
  const tamano = centrada.getSize(new THREE.Vector3())
  const seguro = (valor: number): number =>
    Number.isFinite(valor) && valor > 0 ? valor : 10
  return {
    centro: [0, 0, 0],
    tamano: [seguro(tamano.x), seguro(tamano.y), seguro(tamano.z)],
  }
}

/**
 * Libera geometrías y materiales del modelo. Las texturas se conservan a
 * propósito: el paquete de modelos las comparte en caché y liberarlas dejaría
 * invisible la siguiente apertura del visor.
 */
function liberarObjeto(objeto: THREE.Object3D) {
  objeto.traverse((nodo) => {
    const conGeometria = nodo as THREE.Mesh
    if (conGeometria.isMesh !== true) {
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
