/** Render de Inicio: dos vistas, un contexto; carga exclusiva del navegador. */
import * as THREE from 'three'
import { cargarModelos, type ModeloCargado } from './carga'
import type { PiezaEnVisor } from './configuracion'
import { cargarModelo } from './registro'
import { crearMontajeAnimado, desplazamientoDeMontaje } from './montaje-animado'
import { CONTROLES_INICIALES } from './controles-vista'
import { ajustesDelDispositivo } from './perfil-dispositivo'
import { controlarVisibilidad } from './visibilidad-visor'
import { ANGULO_VERTICAL, vistaCamara, type CajaEscena } from './escena'
import { progresoMontajeInicio } from '../lib/inicio'

interface Entrada {
  raiz: HTMLElement
  lienzo: HTMLElement
  principal: HTMLElement
  detalle: HTMLElement
  piezas: readonly PiezaEnVisor[]
  mostrarDetalle: boolean
  alListo: () => void
  alFallar: () => void
}

export function montarInicio({ raiz, lienzo, principal, detalle, piezas, mostrarDetalle, alListo, alFallar }: Entrada): () => void {
  const calidad = ajustesDelDispositivo()
  const renderizador = new THREE.WebGLRenderer({ alpha: true, antialias: calidad.antialias, powerPreference: 'low-power' })
  renderizador.setPixelRatio(Math.min(window.devicePixelRatio || 1, calidad.pixelRatio))
  renderizador.setClearColor(0, 0)
  renderizador.toneMapping = THREE.ACESFilmicToneMapping
  renderizador.domElement.className = 'block size-full'
  lienzo.appendChild(renderizador.domElement)
  const escena = new THREE.Scene()
  const grupo = new THREE.Group()
  escena.add(grupo, new THREE.HemisphereLight(0xffffff, 0x777777, 3))
  const luz = new THREE.DirectionalLight(0xffffff, 4)
  luz.position.set(40, 60, 80)
  escena.add(luz)
  const miniatura = new THREE.Scene()
  miniatura.add(new THREE.HemisphereLight(0xffffff, 0x777777, 3), luz.clone())
  const camara = new THREE.PerspectiveCamera(ANGULO_VERTICAL, 1, 0.1, 2000)
  const camaraDetalle = camara.clone()
  const reducido = window.matchMedia('(prefers-reduced-motion: reduce)')
  let pausado = false
  let cerrado = false
  let fallado = false
  let cuadro = 0
  let modelos: readonly ModeloCargado[] = []
  let poses: THREE.Vector3[] = []
  let caja: CajaEscena | null = null
  let cajaDetalle: CajaEscena | null = null

  const liberar = (objeto: THREE.Object3D) => {
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    objeto.traverse((hijo) => {
      if (!(hijo instanceof THREE.Mesh)) return
      geometries.add(hijo.geometry)
      for (const material of Array.isArray(hijo.material) ? hijo.material : [hijo.material]) materials.add(material)
    })
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((material) => material.dispose())
  }
  const medir = (objeto: THREE.Object3D): CajaEscena => {
    const limites = new THREE.Box3().setFromObject(objeto)
    return { centro: limites.getCenter(new THREE.Vector3()).toArray(), tamano: limites.getSize(new THREE.Vector3()).toArray() }
  }
  const dibujarVista = (nodo: HTMLElement, escenaVista: THREE.Scene, camera: THREE.PerspectiveCamera, bounds: CajaEscena) => {
    const marco = lienzo.getBoundingClientRect()
    const rect = nodo.getBoundingClientRect()
    const x = rect.left - marco.left
    const y = marco.bottom - rect.bottom
    camera.aspect = rect.width / Math.max(rect.height, 1)
    const vista = vistaCamara('tres-cuartos', bounds, camera.aspect)
    camera.position.set(...vista.posicion)
    camera.lookAt(...vista.objetivo)
    camera.updateProjectionMatrix()
    renderizador.setViewport(x, y, rect.width, rect.height)
    renderizador.setScissor(x, y, rect.width, rect.height)
    renderizador.render(escenaVista, camera)
  }
  const dibujar = () => {
    cuadro = 0
    if (cerrado || fallado || pausado || caja === null) return
    const rect = principal.getBoundingClientRect()
    const progreso = progresoMontajeInicio(rect.top, rect.height, !reducido.matches && calidad.animaciones, window.innerHeight)
    modelos.forEach(({ modelo, pieza }, indice) => {
      const pose = poses[indice]
      if (pose) modelo.position.copy(pose).addScaledVector(desplazamientoDeMontaje(pieza), 1 - progreso)
    })
    renderizador.setSize(lienzo.clientWidth, lienzo.clientHeight, false)
    renderizador.setScissorTest(false)
    renderizador.clear()
    renderizador.setScissorTest(true)
    dibujarVista(principal, escena, camara, caja)
    if (cajaDetalle) dibujarVista(detalle, miniatura, camaraDetalle, cajaDetalle)
  }
  const solicitar = () => { if (!cerrado && !fallado && !pausado && cuadro === 0) cuadro = requestAnimationFrame(dibujar) }
  const fallar = () => {
    fallado = true
    renderizador.domElement.remove()
    alFallar()
  }
  const montaje = crearMontajeAnimado({ grupo, liberar, animaciones: false })
  montaje.aplicarControles({ ...CONTROLES_INICIALES, vidrio: false, cables: false }, null)
  const carga = cargarModelos({ piezas, cargar: cargarModelo, liberar,
    montar: (cargados) => {
      montaje.agregar(cargados)
      modelos = cargados
      poses = modelos.map(({ modelo }) => modelo.position.clone())
      caja = medir(grupo)
      const gpu = cargados.find(({ pieza }) => pieza.categoria === 'gpu')
      if (gpu && mostrarDetalle) {
        // La miniatura comparte geometrías y materiales; el montaje los libera una sola vez.
        const copia = gpu.modelo.clone(true)
        copia.position.set(0, 0, 0)
        miniatura.add(copia)
        cajaDetalle = medir(copia)
      }
      alListo()
      solicitar()
    },
    alFallar: fallar,
  })
  const visibilidad = controlarVisibilidad({
    oculto: () => document.visibilityState === 'hidden',
    observarPantalla: (elemento, aviso) => {
      const observador = new IntersectionObserver((entradas) => {
        const ultima = entradas[entradas.length - 1]
        if (ultima) aviso(ultima.isIntersecting)
      })
      observador.observe(elemento)
      return () => observador.disconnect()
    },
    alCambiarDocumento: (aviso) => {
      document.addEventListener('visibilitychange', aviso)
      return () => document.removeEventListener('visibilitychange', aviso)
    },
  }, raiz, (nuevoPausado) => { pausado = nuevoPausado; if (!pausado) solicitar() })
  const resize = new ResizeObserver(solicitar)
  resize.observe(raiz)
  window.addEventListener('scroll', solicitar, { passive: true })
  reducido.addEventListener('change', solicitar)
  const perderContexto = (evento: Event) => { evento.preventDefault(); fallar() }
  renderizador.domElement.addEventListener('webglcontextlost', perderContexto)
  return () => {
    cerrado = true
    cancelAnimationFrame(cuadro)
    carga.cancelar()
    resize.disconnect()
    visibilidad()
    window.removeEventListener('scroll', solicitar)
    reducido.removeEventListener('change', solicitar)
    renderizador.domElement.removeEventListener('webglcontextlost', perderContexto)
    montaje.desmontar()
    miniatura.clear()
    renderizador.dispose()
    renderizador.forceContextLoss()
    renderizador.domElement.remove()
  }
}
