/**
 * Ciclo de redibujo del visor (spec 4.6).
 *
 * El hallazgo sospechaba que el giro automático podía mover la cámara sin
 * redibujar porque `controles.update()` no activaba las condiciones del ciclo.
 * Esta prueba usa el `OrbitControls` real para dejar constancia del contrato:
 * `update()` devuelve `true` y emite `change` cuando el giro mueve la cámara, y
 * el oyente `change` que ya registra el visor dibuja. En reposo no hay aviso ni
 * dibujo; al detener el giro, la amortiguación se asienta y el dibujo cesa.
 *
 * El montaje se simula con `animando = false`, que es lo que devuelve
 * `actualizar()` con las animaciones apagadas (reduced motion) o ya asentadas.
 */
import { expect, test } from 'bun:test'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cuadroNecesitaDibujo } from './ciclo-visor'

/**
 * Elemento mínimo que `OrbitControls` necesita para conectarse.
 *
 * No hay DOM ni WebGL: la órbita solo lee y escribe listeners, `style` y
 * `ownerDocument`. Así la prueba corre con `bun test`.
 */
function lienzoFalso(): HTMLElement {
  const documento = {
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const elemento = {
    ownerDocument: documento,
    style: {} as Record<string, string>,
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  return elemento as unknown as HTMLElement
}

interface EscenaDePrueba {
  camara: THREE.PerspectiveCamera
  controles: OrbitControls
  /** Un cuadro del ciclo; `animando` es lo que devuelve el montaje animado. */
  cuadro: (animando?: boolean) => boolean
  /** Dibujos pedidos: por el oyente `change` y por la condición del ciclo. */
  dibujos: () => number
  /** Avisos `change` emitidos por `OrbitControls.update()`. */
  cambios: () => number
}

/** Escena mínima con los controles reales y el mismo camino de dibujo. */
function escena(giro: boolean): EscenaDePrueba {
  const camara = new THREE.PerspectiveCamera(38, 1, 0.1, 1000)
  camara.position.set(12, 9, 12)
  const controles = new OrbitControls(camara, lienzoFalso())
  controles.enableDamping = true
  controles.dampingFactor = 0.09
  controles.autoRotateSpeed = 0.8
  controles.autoRotate = giro
  let dibujos = 0
  let cambios = 0
  // Mismo camino que el visor: el oyente `change` existente redibuja.
  controles.addEventListener('change', () => {
    cambios += 1
    dibujos += 1
  })
  const cuadro = (animando = false): boolean => {
    const movido = controles.update()
    if (cuadroNecesitaDibujo(animando, movido, () => false)) {
      dibujos += 1
      return true
    }
    return false
  }
  return { camara, controles, cuadro, dibujos: () => dibujos, cambios: () => cambios }
}

test('el giro automático mueve la cámara y redibuja aunque el montaje esté quieto', () => {
  const prueba = escena(true)
  const inicial = prueba.camara.position.clone()

  expect(prueba.cuadro()).toBe(true)
  expect(prueba.cuadro()).toBe(true)

  // El oyente `change` existente también dibuja: no depende de `movido`.
  expect(prueba.cambios()).toBeGreaterThan(0)
  expect(prueba.dibujos()).toBeGreaterThan(0)
  expect(prueba.camara.position.distanceTo(inicial)).toBeGreaterThan(0)
})

test('en reposo, sin giro ni animación, no redibuja ni mueve la cámara', () => {
  const prueba = escena(false)
  const inicial = prueba.camara.position.clone()

  expect(prueba.cuadro()).toBe(false)
  expect(prueba.cuadro()).toBe(false)

  expect(prueba.cambios()).toBe(0)
  expect(prueba.dibujos()).toBe(0)
  expect(prueba.camara.position.distanceTo(inicial)).toBe(0)
})

test('al detener el giro la amortiguación se asienta y deja de redibujar', () => {
  const prueba = escena(true)
  for (let cuadros = 0; cuadros < 5; cuadros += 1) {
    expect(prueba.cuadro()).toBe(true)
  }
  expect(prueba.dibujos()).toBeGreaterThan(0)

  prueba.controles.autoRotate = false
  // Espera a que la amortiguación deje de emitir `change`.
  let quietos = 0
  let pasos = 0
  while (quietos < 120 && pasos < 600) {
    const antes = prueba.cambios()
    prueba.cuadro()
    quietos = prueba.cambios() === antes ? quietos + 1 : 0
    pasos += 1
  }
  expect(pasos).toBeLessThan(600)

  // Asentada, la escena no vuelve a dibujar ni a avisar cambios; cualquier
  // deriva residual queda por debajo del umbral de la órbita y no se ve.
  const dibujos = prueba.dibujos()
  const cambios = prueba.cambios()
  const posicion = prueba.camara.position.clone()
  for (let cuadros = 0; cuadros < 120; cuadros += 1) {
    expect(prueba.cuadro()).toBe(false)
  }
  expect(prueba.dibujos()).toBe(dibujos)
  expect(prueba.cambios()).toBe(cambios)
  expect(prueba.camara.position.distanceTo(posicion)).toBeLessThan(1e-4)
})
