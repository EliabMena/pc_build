/** Render de Inicio: dos vistas, un contexto; carga exclusiva del navegador. */
import * as THREE from 'three'
import { cargarModelos, type ModeloCargado } from './carga'
import type { PiezaEnVisor } from './configuracion'
import { cargarModelo } from './registro'
import { crearMontajeAnimado, desplazamientoDeMontaje } from './montaje-animado'
import { CONTROLES_INICIALES } from './controles-vista'
import { ajustesDelDispositivo } from './perfil-dispositivo'
import { controlarVisibilidad } from './visibilidad-visor'
import { ANGULO_VERTICAL, vistaCamara, type CajaEscena, type VistaResuelta } from './escena'
import { estadoDetalleInicio, progresoMontajeInicio } from '../lib/inicio'

interface Entrada {
  raiz: HTMLElement
  lienzo: HTMLElement
  principal: HTMLElement
  detalle: HTMLElement
  piezas: readonly PiezaEnVisor[]
  alCambiarDetalle: (pieza: PiezaEnVisor) => void
  alListo: () => void
  alFallar: () => void
}

export function detalleRepresentativo<T extends { pieza: { componenteId?: number } }>(entradas: readonly T[]): T[] {
  const vistos = new Set<number>()
  return entradas.filter(({ pieza }) => {
    if (pieza.componenteId === undefined) return true
    if (vistos.has(pieza.componenteId)) return false
    vistos.add(pieza.componenteId)
    return true
  })
}

export function segundosTranscurridos(anterior: number | null, ahora: number): number {
  return anterior === null ? 0 : Math.max(0, (ahora - anterior) / 1000)
}

/** Acercamiento máximo al montar: 15 % sobre la vista amplia del despiezado. */
const ACERCAMIENTO_MONTAJE = 0.85

/**
 * Distancia de cámara del montaje: arranca en el encuadre amplio (piezas
 * despiezadas) y baja con el progreso hasta la distancia que pide el armado,
 * sin pasar del 85 % de la amplia. La caja intermedia del bucle siempre queda
 * entre ambos encuadres, así que el recorrido no recorta la geometría.
 */
export function distanciaMontajeInicio(amplia: number, montada: number, progreso: number): number {
  const t = Math.max(0, Math.min(1, progreso))
  const requerida = montada + (amplia - montada) * (1 - t)
  return Math.max(requerida, amplia * ACERCAMIENTO_MONTAJE)
}

/** Acerca la cámara sobre el objetivo, sobre la misma dirección de vista. */
const distanciaVista = (vista: VistaResuelta) =>
  Math.hypot(vista.posicion[0] - vista.objetivo[0], vista.posicion[1] - vista.objetivo[1], vista.posicion[2] - vista.objetivo[2])

export function acercarVista(vista: VistaResuelta, distancia: number): VistaResuelta {
  const [ox, oy, oz] = vista.objetivo
  const dx = vista.posicion[0] - ox
  const dy = vista.posicion[1] - oy
  const dz = vista.posicion[2] - oz
  const actual = distanciaVista(vista)
  if (!Number.isFinite(actual) || actual < 1e-6) return vista
  const factor = distancia / actual
  return { objetivo: vista.objetivo, posicion: [ox + dx * factor, oy + dy * factor, oz + dz * factor] }
}

export function montarInicio({ raiz, lienzo, principal, detalle, piezas, alCambiarDetalle, alListo, alFallar }: Entrada): () => void {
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
  let cajaMontada: CajaEscena | null = null
  let cajaDetalle: CajaEscena | null = null
  let tiempo = 0
  let anterior: number | null = null
  let indiceDetalle: number | null = null
  const detalles: { pieza: PiezaEnVisor; grupo: THREE.Group; caja: CajaEscena }[] = []
  let desplazamientos: THREE.Vector3[] = []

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
  const dibujarVista = (nodo: HTMLElement, escenaVista: THREE.Scene, camera: THREE.PerspectiveCamera, bounds: CajaEscena, acercamiento?: { caja: CajaEscena; progreso: number }) => {
    const marco = lienzo.getBoundingClientRect()
    const rect = nodo.getBoundingClientRect()
    const x = rect.left - marco.left
    const y = marco.bottom - rect.bottom
    camera.aspect = rect.width / Math.max(rect.height, 1)
    const vista = vistaCamara('tres-cuartos', bounds, camera.aspect)
    const encuadre = acercamiento
      ? acercarVista(vista, distanciaMontajeInicio(distanciaVista(vista), distanciaVista(vistaCamara('tres-cuartos', acercamiento.caja, camera.aspect)), acercamiento.progreso))
      : vista
    camera.position.set(...encuadre.posicion)
    camera.lookAt(...encuadre.objetivo)
    camera.updateProjectionMatrix()
    renderizador.setViewport(x, y, rect.width, rect.height)
    renderizador.setScissor(x, y, rect.width, rect.height)
    renderizador.render(escenaVista, camera)
  }
  const dibujar = (ahora: number) => {
    cuadro = 0
    if (cerrado || fallado || pausado || caja === null) return
    const animar = !reducido.matches && calidad.animaciones
    if (animar) tiempo += segundosTranscurridos(anterior, ahora)
    anterior = animar ? ahora : null
    const progreso = progresoMontajeInicio(tiempo, animar)
    modelos.forEach(({ modelo }, indice) => {
      const pose = poses[indice]
      const desplazamiento = desplazamientos[indice]
      if (pose && desplazamiento) modelo.position.copy(pose).addScaledVector(desplazamiento, 1 - progreso)
    })
    const estado = estadoDetalleInicio(tiempo, detalles.length, animar)
    if (estado.indice !== null) {
      const actual = detalles[estado.indice]
      if (actual) {
        if (indiceDetalle !== estado.indice) {
          detalles.forEach(({ grupo }, indice) => { grupo.visible = indice === estado.indice })
          indiceDetalle = estado.indice
          cajaDetalle = actual.caja
          alCambiarDetalle(actual.pieza)
        }
        actual.grupo.rotation.y = estado.giro
        actual.grupo.scale.setScalar(estado.escala)
      }
    }
    renderizador.setSize(lienzo.clientWidth, lienzo.clientHeight, false)
    renderizador.setScissorTest(false)
    renderizador.clear()
    renderizador.setScissorTest(true)
    dibujarVista(principal, escena, camara, caja, cajaMontada ? { caja: cajaMontada, progreso } : undefined)
    if (cajaDetalle) dibujarVista(detalle, miniatura, camaraDetalle, cajaDetalle)
    if (animar) solicitar()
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
      desplazamientos = modelos.map(({ pieza }) => desplazamientoDeMontaje(pieza))
      // Encuadre amplio para todo el recorrido: el zoom se limita a un 15 % y
      // nunca baja de lo que pide el armado, así que no recorta ni bombea.
      const limites = new THREE.Box3().setFromObject(grupo)
      cajaMontada = medir(grupo)
      modelos.forEach(({ modelo }, indice) => {
        modelo.position.add(desplazamientos[indice]!)
      })
      limites.union(new THREE.Box3().setFromObject(grupo))
      modelos.forEach(({ modelo }, indice) => { modelo.position.copy(poses[indice]!) })
      caja = { centro: limites.getCenter(new THREE.Vector3()).toArray(), tamano: limites.getSize(new THREE.Vector3()).toArray() }
      const ordenados = [...cargados].sort((a, b) => Number(b.pieza.categoria === 'gpu') - Number(a.pieza.categoria === 'gpu'))
      for (const { modelo, pieza } of detalleRepresentativo(ordenados)) {
        // Comparte geometrías/materiales: el montaje los libera una sola vez.
        const copia = modelo.clone(true)
        copia.position.set(0, 0, 0)
        const bounds = medir(copia)
        copia.position.sub(new THREE.Vector3(...bounds.centro))
        const giro = new THREE.Group()
        giro.add(copia)
        giro.visible = false
        miniatura.add(giro)
        const diametro = Math.hypot(bounds.tamano[0], bounds.tamano[2])
        detalles.push({ pieza, grupo: giro, caja: { centro: [0, 0, 0], tamano: [diametro, bounds.tamano[1], diametro] } })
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
  }, raiz, (nuevoPausado) => {
    pausado = nuevoPausado
    anterior = null
    if (pausado) { cancelAnimationFrame(cuadro); cuadro = 0 }
    else solicitar()
  })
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
