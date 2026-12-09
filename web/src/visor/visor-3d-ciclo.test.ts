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
import {
  cuadroNecesitaDibujo,
  iniciarCicloVisor,
  type CicloVisor,
} from './ciclo-visor'
import { controlarVisibilidad, type ObservadorVisibilidad } from './visibilidad-visor'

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

interface RelojControlado {
  pedirCuadro: (siguiente: (ahora: number) => void) => number
  cancelarCuadro: (identificador: number) => void
  ahora: () => number
  /** Ejecuta el cuadro pendiente con el reloj avanzado. */
  avanzar: (ms: number) => void
  hayCuadroPendiente: () => boolean
  cancelaciones: () => number
}

/**
 * `requestAnimationFrame` y `performance.now` bajo control.
 *
 * Guarda un solo cuadro pendiente, como el navegador, y devuelve el tiempo
 * avanzado al ejecutarlo. Así la prueba dispara cada cuadro a mano y mide el
 * delta que recibe el montaje sin esperar al reloj real.
 */
function relojControlado(): RelojControlado {
  let tiempo = 0
  let pendiente: ((ahora: number) => void) | null = null
  let identificador = 0
  let cancelaciones = 0
  return {
    pedirCuadro: (siguiente) => {
      pendiente = siguiente
      identificador += 1
      return identificador
    },
    cancelarCuadro: () => {
      cancelaciones += 1
      pendiente = null
    },
    ahora: () => tiempo,
    avanzar: (ms) => {
      tiempo += ms
      const cuadro = pendiente
      pendiente = null
      cuadro?.(tiempo)
    },
    hayCuadroPendiente: () => pendiente !== null,
    cancelaciones: () => cancelaciones,
  }
}

interface EscenaProduccion {
  camara: THREE.PerspectiveCamera
  controles: OrbitControls
  reloj: RelojControlado
  ciclo: CicloVisor
  /** Dibujos pedidos por el oyente `change` y por la condición del ciclo. */
  dibujos: () => number
  /** Avisos `change` emitidos por `OrbitControls.update()`. */
  cambios: () => number
  /** Deltas que recibió el montaje animado, en segundos. */
  deltas: () => readonly number[]
  avanzar: (cuadros?: number, ms?: number) => void
}

/**
 * Escena con el ciclo real extraído de `montarEscena`, `OrbitControls` real y
 * un espía de dibujo en lugar del renderizador WebGL.
 *
 * `animar` representa al montaje animado: por defecto devuelve `false`, como
 * con las animaciones apagadas por `prefers-reduced-motion` o ya asentadas.
 * El oyente `change` dibuja igual que en el visor; el ciclo vuelve a comprobar
 * sus tres fuentes. Sin DOM ni WebGL.
 */
function escenaProduccion(
  giro: boolean,
  animar: (dt: number) => boolean = () => false,
): EscenaProduccion {
  const camara = new THREE.PerspectiveCamera(38, 1, 0.1, 1000)
  camara.position.set(12, 9, 12)
  const controles = new OrbitControls(camara, lienzoFalso())
  controles.enableDamping = true
  controles.dampingFactor = 0.09
  controles.autoRotateSpeed = 0.8
  controles.autoRotate = giro

  let dibujos = 0
  let cambios = 0
  let actualizandoControles = false
  const deltas: number[] = []
  const dibujar = () => {
    dibujos += 1
  }
  const mantenerFuera = () => false
  controles.addEventListener('change', () => {
    cambios += 1
    // Mismo orden que `alCambiar` en el visor: el `change` que nace de un
    // `update()` programático no dibuja; el llamador lo hace una sola vez.
    mantenerFuera()
    if (actualizandoControles) return
    dibujar()
  })
  const actualizarControles = () => {
    actualizandoControles = true
    try {
      return controles.update()
    } finally {
      actualizandoControles = false
    }
  }

  const reloj = relojControlado()
  const ciclo = iniciarCicloVisor({
    pedirCuadro: reloj.pedirCuadro,
    cancelarCuadro: reloj.cancelarCuadro,
    ahora: reloj.ahora,
    animarMontaje: (dt) => {
      deltas.push(dt)
      return animar(dt)
    },
    actualizarControles,
    mantenerFuera,
    dibujar,
  })

  return {
    camara,
    controles,
    reloj,
    ciclo,
    dibujos: () => dibujos,
    cambios: () => cambios,
    deltas: () => deltas,
    avanzar: (cuadros = 1, ms = 1000 / 60) => {
      for (let cuadro = 0; cuadro < cuadros; cuadro += 1) {
        reloj.avanzar(ms)
      }
    },
  }
}

test('el ciclo real con RAF controlado mueve la cámara y dibuja varios cuadros', () => {
  const prueba = escenaProduccion(true)
  const inicial = prueba.camara.position.clone()

  prueba.avanzar(5)

  expect(prueba.camara.position.distanceTo(inicial)).toBeGreaterThan(0)
  expect(prueba.dibujos()).toBeGreaterThanOrEqual(5)
  // El ciclo sigue vivo: dejó agendado el cuadro siguiente.
  expect(prueba.reloj.hayCuadroPendiente()).toBe(true)
})

test('el ciclo entrega al montaje un delta en segundos acotado a 0.1', () => {
  const prueba = escenaProduccion(false)

  prueba.avanzar(1, 16)
  prueba.avanzar(1, 1000)

  expect(prueba.deltas()[0]).toBeCloseTo(0.016, 6)
  expect(prueba.deltas()[1]).toBe(0.1)
})

test('el ciclo en reposo no dibuja ni mueve la cámara aunque siga agendado', () => {
  const prueba = escenaProduccion(false)
  const inicial = prueba.camara.position.clone()

  prueba.avanzar(10)

  expect(prueba.dibujos()).toBe(0)
  expect(prueba.camara.position.distanceTo(inicial)).toBe(0)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(true)
})

test('al apagar el giro la amortiguación se asienta y el ciclo deja de dibujar', () => {
  const prueba = escenaProduccion(true)
  prueba.avanzar(5)
  expect(prueba.dibujos()).toBeGreaterThan(0)

  prueba.controles.autoRotate = false
  let quietos = 0
  let cuadros = 0
  while (quietos < 60 && cuadros < 600) {
    const antes = prueba.dibujos()
    prueba.avanzar(1)
    quietos = prueba.dibujos() === antes ? quietos + 1 : 0
    cuadros += 1
  }
  expect(cuadros).toBeLessThan(600)

  const dibujos = prueba.dibujos()
  const posicion = prueba.camara.position.clone()
  prueba.avanzar(120)
  expect(prueba.dibujos()).toBe(dibujos)
  expect(prueba.camara.position.distanceTo(posicion)).toBeLessThan(1e-4)
})

test('cancelar el ciclo suelta el RAF pendiente y no vuelve a dibujar', () => {
  const prueba = escenaProduccion(true)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(true)

  prueba.ciclo.cancelar()
  expect(prueba.reloj.cancelaciones()).toBe(1)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(false)

  prueba.avanzar(5)
  expect(prueba.dibujos()).toBe(0)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(false)
})

test('sin animaciones (reduced motion) el giro apagado no dibuja y encenderlo redibuja', () => {
  const prueba = escenaProduccion(false)
  const inicial = prueba.camara.position.clone()

  prueba.avanzar(5)
  expect(prueba.dibujos()).toBe(0)

  // Cambio de controles: el giro se enciende cuando el montaje sigue quieto.
  prueba.controles.autoRotate = true
  prueba.avanzar(5)
  expect(prueba.dibujos()).toBeGreaterThan(0)
  expect(prueba.camara.position.distanceTo(inicial)).toBeGreaterThan(0)
})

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

/** Observador de visibilidad falso, con las dos señales del visor. */
function observadorVisibilidad() {
  let oculto = false
  let avisoDocumento: (() => void) | null = null
  let avisoPantalla: ((visible: boolean) => void) | null = null
  const observador: ObservadorVisibilidad = {
    oculto: () => oculto,
    observarPantalla: (_elemento, aviso) => {
      avisoPantalla = aviso
      return () => {
        avisoPantalla = null
      }
    },
    alCambiarDocumento: (aviso) => {
      avisoDocumento = aviso
      return () => {
        avisoDocumento = null
      }
    },
  }
  return {
    observador,
    ocultar: (nuevo: boolean) => {
      oculto = nuevo
      avisoDocumento?.()
    },
    mostrarPantalla: (visible: boolean) => avisoPantalla?.(visible),
  }
}

test('un cuadro con giro dibuja una sola vez: el change programático no duplica', () => {
  const prueba = escenaProduccion(true)
  prueba.avanzar(10)

  // Cada actualización emitió `change`, pero solo el ciclo dibujó.
  expect(prueba.cambios()).toBeGreaterThanOrEqual(10)
  expect(prueba.dibujos()).toBe(10)
})

test('visibilidad: oculto pausa el ciclo real y visible lo reanuda', () => {
  const prueba = escenaProduccion(true)
  prueba.avanzar(3)
  expect(prueba.dibujos()).toBe(3)

  const visibilidad = observadorVisibilidad()
  const baja = controlarVisibilidad(visibilidad.observador, {} as Element, (pausado) => {
    if (pausado) {
      prueba.ciclo.pausar()
      return
    }
    prueba.ciclo.reanudar()
  })

  visibilidad.mostrarPantalla(false)
  expect(prueba.ciclo.estaActivo()).toBe(false)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(false)
  prueba.avanzar(30)
  expect(prueba.dibujos()).toBe(3)

  visibilidad.mostrarPantalla(true)
  expect(prueba.ciclo.estaActivo()).toBe(true)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(true)
  prueba.avanzar(1)
  expect(prueba.dibujos()).toBe(4)
  expect(prueba.deltas()[prueba.deltas().length - 1]).toBeCloseTo(1 / 60, 3)

  baja()
})
