/**
 * Texturas RGB del cooler (spec 4.6).
 *
 * El `setLed` del paquete de modelos reemplaza los mapas del anillo y del
 * espejo por texturas de una caché compartida (`ringTex` y `mirrorTex`), no por
 * texturas nuevas de cada modelo. Esta regresión monta coolers reales con un
 * canvas falso y comprueba que alternar el RGB reutiliza esos mapas, que dos
 * coolers los comparten y que desmontar no libera ninguno: liberarlos dejaría
 * sin textura a otra instancia o a la próxima carga.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import type { ModeloCargado } from './carga'
import type { PiezaEnVisor } from './configuracion'
import { CONTROLES_INICIALES, alternarControl } from './controles-vista'
import { crearMontajeAnimado, type MontajeAnimado } from './montaje-animado'

/** Contexto 2D mínimo: cualquier método de dibujo no hace nada. */
function contextoFalso(): CanvasRenderingContext2D {
  const gradiente = { addColorStop: () => {} }
  return new Proxy(
    {},
    {
      get: (_destino, propiedad) => {
        if (
          propiedad === 'createLinearGradient' ||
          propiedad === 'createConicGradient' ||
          propiedad === 'createRadialGradient'
        ) {
          return () => gradiente
        }
        if (propiedad === 'measureText') {
          return () => ({ width: 10 })
        }
        return () => {}
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D
}

/** Canvas mínimo para las texturas procedurales del paquete de modelos. */
function lienzoFalso(): HTMLCanvasElement {
  return {
    width: 1,
    height: 1,
    getContext: () => contextoFalso(),
  } as unknown as HTMLCanvasElement
}

Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => lienzoFalso() },
  configurable: true,
})

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'document')
})

const { buildCooler } = await import('./modelos/cooler.js')

const COOLER: PiezaEnVisor = {
  categoria: 'cooler',
  clave: 'cooler_liquid',
  anclaje: { tipo: 'cpu' },
  componenteId: 7,
}

/** Mapa de una de las mallas con textura del cooler. */
function mapa(modelo: THREE.Object3D, nombre: string): THREE.Texture {
  const malla = modelo.getObjectByName(nombre) as THREE.Mesh | undefined
  if (malla === undefined) {
    throw new Error(`falta la malla ${nombre}`)
  }
  const material = malla.material as THREE.MeshBasicMaterial
  if (material.map === null) {
    throw new Error(`${nombre} se quedó sin textura`)
  }
  return material.map
}

/** Aplica el LED sin pasar por el montaje, como haría otra instancia. */
function encender(modelo: THREE.Object3D, encendido: boolean): void {
  const setLed = (modelo.userData as { setLed?: (valor: boolean) => void }).setLed
  if (setLed === undefined) {
    throw new Error('el cooler no expone setLed')
  }
  setLed(encendido)
}

/**
 * Vigila `dispose` de cada textura vista. Se registra después de cada
 * alternancia, así una llamada sobre una textura anterior queda registrada.
 */
function vigilar(
  textura: THREE.Texture,
  liberadas: THREE.Texture[],
  vigiladas: WeakSet<THREE.Texture>,
): void {
  if (vigiladas.has(textura)) {
    return
  }
  vigiladas.add(textura)
  const original = textura.dispose.bind(textura)
  textura.dispose = () => {
    liberadas.push(textura)
    original()
  }
}

/** Libera como el visor: geometrías y materiales, nunca las texturas. */
function liberarComoVisor(objeto: THREE.Object3D): void {
  objeto.traverse((nodo) => {
    const malla = nodo as THREE.Mesh & THREE.LineSegments
    if (malla.isMesh !== true && malla.isLineSegments !== true) {
      return
    }
    malla.geometry.dispose()
    const materiales = Array.isArray(malla.material) ? malla.material : [malla.material]
    for (const material of materiales) {
      material.dispose()
    }
  })
}

function montar(liberar: (objeto: THREE.Object3D) => void): {
  grupo: THREE.Group
  montaje: MontajeAnimado
} {
  const grupo = new THREE.Group()
  const montaje = crearMontajeAnimado({ grupo, liberar, animaciones: false })
  return { grupo, montaje }
}

function cargado(modelo: THREE.Object3D): ModeloCargado {
  return { pieza: COOLER, modelo }
}

describe('texturas RGB del cooler (4.6)', () => {
  test('alternar el RGB reutiliza la caché del paquete y no libera texturas', () => {
    const cooler = buildCooler('LIQUID')
    const liberadas: THREE.Texture[] = []
    const vigiladas = new WeakSet<THREE.Texture>()
    const anilloEncendido = mapa(cooler, 'rgb_ring')
    const espejoEncendido = mapa(cooler, 'infinity_mirror')
    for (const textura of [anilloEncendido, espejoEncendido]) {
      vigilar(textura, liberadas, vigiladas)
    }
    const logo = cooler.getObjectByName('pump_logo') as THREE.Mesh
    const materialLogo = logo.material as THREE.MeshStandardMaterial

    const { montaje } = montar(liberarComoVisor)
    montaje.retirar([COOLER])
    montaje.agregar([cargado(cooler)])
    expect(mapa(cooler, 'rgb_ring')).toBe(anilloEncendido)
    expect(materialLogo.opacity).toBe(1)

    const vistas = new Set<THREE.Texture>([anilloEncendido, espejoEncendido])
    let apagado: THREE.Texture | null = null
    let estado = CONTROLES_INICIALES
    for (let vuelta = 0; vuelta < 8; vuelta += 1) {
      estado = alternarControl(estado, 'rgb')
      montaje.aplicarControles(estado, null)

      const anillo = mapa(cooler, 'rgb_ring')
      const espejo = mapa(cooler, 'infinity_mirror')
      vistas.add(anillo)
      vistas.add(espejo)
      vigilar(anillo, liberadas, vigiladas)
      vigilar(espejo, liberadas, vigiladas)

      if (estado.rgb) {
        expect(anillo).toBe(anilloEncendido)
        expect(espejo).toBe(espejoEncendido)
        expect(materialLogo.opacity).toBe(1)
      } else {
        if (apagado === null) {
          apagado = anillo
        }
        expect(anillo).toBe(apagado)
        expect(anillo).not.toBe(anilloEncendido)
        expect(espejo).not.toBe(espejoEncendido)
        expect(materialLogo.opacity).toBe(0.35)
      }
    }

    // Exactamente dos texturas por ranura: una encendida y otra apagada.
    if (apagado === null) {
      throw new Error('la alternancia no generó el mapa apagado')
    }
    expect(vistas.size).toBe(4)
    expect(liberadas).toHaveLength(0)

    montaje.desmontar()
    expect(liberadas).toHaveLength(0)

    // La caché sigue sirviendo después de desmontar el primer cooler.
    const otro = buildCooler('LIQUID')
    expect(mapa(otro, 'rgb_ring')).toBe(anilloEncendido)
    encender(otro, false)
    expect(mapa(otro, 'rgb_ring')).toBe(apagado)
    expect(liberadas).toHaveLength(0)
  })

  test('dos coolers comparten las texturas y desmontar uno no rompe al otro', () => {
    const uno = buildCooler('LIQUID')
    const dos = buildCooler('LIQUID')
    const liberadas: THREE.Texture[] = []
    const vigiladas = new WeakSet<THREE.Texture>()
    for (const textura of [
      mapa(uno, 'rgb_ring'),
      mapa(uno, 'infinity_mirror'),
      mapa(dos, 'rgb_ring'),
      mapa(dos, 'infinity_mirror'),
    ]) {
      vigilar(textura, liberadas, vigiladas)
    }

    expect(mapa(uno, 'rgb_ring')).toBe(mapa(dos, 'rgb_ring'))
    expect(mapa(uno, 'infinity_mirror')).toBe(mapa(dos, 'infinity_mirror'))

    const { montaje } = montar(liberarComoVisor)
    montaje.retirar([COOLER])
    montaje.agregar([cargado(uno)])
    const anilloEncendido = mapa(dos, 'rgb_ring')
    montaje.aplicarControles(alternarControl(CONTROLES_INICIALES, 'rgb'), null)
    const apagadoUno = mapa(uno, 'rgb_ring')
    expect(apagadoUno).not.toBe(anilloEncendido)

    // El segundo cooler, aún sin montar, conserva el mismo mapa encendido.
    expect(mapa(dos, 'rgb_ring')).toBe(anilloEncendido)
    montaje.desmontar()
    expect(liberadas).toHaveLength(0)

    // Y puede apagarse después sin haber perdido su textura compartida.
    encender(dos, false)
    expect(mapa(dos, 'rgb_ring')).toBe(apagadoUno)
    expect(liberadas).toHaveLength(0)
  })
})
