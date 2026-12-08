/**
 * Renderizador del visor 3D (spec 4.1).
 *
 * Este módulo importa `three` y el paquete de modelos: solo entra en el bundle
 * del cliente porque `visor.tsx` lo carga con `lazy` después del montaje.
 */
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { cargarModelo, type ClaveModelo } from './registro'

interface Visor3DProps {
  clave: ClaveModelo
}

export default function Visor3D({ clave }: Visor3DProps) {
  const contenedor = useRef<HTMLDivElement | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const nodo = contenedor.current
    if (nodo === null) {
      return
    }
    let activo = true
    let desmontar: (() => void) | null = null

    void cargarModelo(clave)
      .then((modelo) => {
        if (!activo) {
          return
        }
        desmontar = montarEscena(nodo, modelo)
      })
      .catch(() => {
        if (activo) {
          setError(true)
        }
      })

    return () => {
      activo = false
      desmontar?.()
    }
  }, [clave])

  if (error) {
    return (
      <p role="alert" className="rounded-xl border border-error bg-error-container p-gutter-md text-body-sm text-on-error-container">
        No se pudo cargar el visor 3D. Prueba a recargar la página.
      </p>
    )
  }

  return (
    <div
      ref={contenedor}
      role="img"
      aria-label={`Vista 3D del modelo ${clave}`}
      className="h-80 w-full overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low sm:h-96"
    />
  )
}

function montarEscena(contenedor: HTMLDivElement, modelo: THREE.Object3D): () => void {
  const escena = new THREE.Scene()
  escena.background = new THREE.Color(0x10141b)
  escena.add(modelo)

  const camara = new THREE.PerspectiveCamera(38, 1, 0.1, 2000)
  const renderizador = new THREE.WebGLRenderer({ antialias: true })
  renderizador.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderizador.toneMapping = THREE.ACESFilmicToneMapping
  renderizador.domElement.className = 'block size-full'
  contenedor.appendChild(renderizador.domElement)

  escena.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a1d22, 1.3))
  const clave = new THREE.DirectionalLight(0xffffff, 2)
  clave.position.set(18, 26, 30)
  escena.add(clave)
  const relleno = new THREE.DirectionalLight(0x9dc0ff, 0.9)
  relleno.position.set(-20, 6, -18)
  escena.add(relleno)
  const frontal = new THREE.DirectionalLight(0xffffff, 1.2)
  frontal.position.set(4, 8, 36)
  escena.add(frontal)

  encuadrar(camara, modelo)

  const dibujar = () => {
    const ancho = Math.max(contenedor.clientWidth, 1)
    const alto = Math.max(contenedor.clientHeight, 1)
    renderizador.setSize(ancho, alto, false)
    camara.aspect = ancho / alto
    camara.updateProjectionMatrix()
    renderizador.render(escena, camara)
  }

  dibujar()

  const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(dibujar)
  observador?.observe(contenedor)
  window.addEventListener('resize', dibujar)

  return () => {
    observador?.disconnect()
    window.removeEventListener('resize', dibujar)
    renderizador.dispose()
    renderizador.domElement.remove()
    liberar(modelo)
  }
}

/** Coloca la cámara a una distancia que deja ver el modelo completo. */
function encuadrar(camara: THREE.PerspectiveCamera, modelo: THREE.Object3D) {
  modelo.updateMatrixWorld(true)
  const caja = new THREE.Box3().setFromObject(modelo)
  const centro = caja.getCenter(new THREE.Vector3())
  const tamano = caja.getSize(new THREE.Vector3())
  const radio = Math.max(tamano.x, tamano.y, tamano.z) / 2
  const distancia = (radio / Math.sin(THREE.MathUtils.degToRad(camara.fov) / 2)) * 1.2
  camara.position.set(
    centro.x + distancia * 0.8,
    centro.y + distancia * 0.5,
    centro.z + distancia * 0.9,
  )
  camara.near = Math.max(distancia / 100, 0.05)
  camara.far = distancia * 20
  camara.lookAt(centro)
  camara.updateProjectionMatrix()
}

/** Libera geometrías, materiales y texturas del modelo al desmontar. */
function liberar(objeto: THREE.Object3D) {
  objeto.traverse((nodo) => {
    const malla = nodo as THREE.Mesh
    if (malla.isMesh !== true) {
      return
    }
    malla.geometry.dispose()
    const materiales = Array.isArray(malla.material) ? malla.material : [malla.material]
    for (const material of materiales) {
      const textura = (material as THREE.Material & { map?: THREE.Texture | null }).map
      textura?.dispose()
      material.dispose()
    }
  })
}
