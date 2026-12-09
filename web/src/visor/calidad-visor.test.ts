/**
 * Calidad adaptable del visor (spec 4.7).
 *
 * Equipos débiles y móviles deben bajar resolución, detalle y animaciones sin
 * tocar la escena de 4.2. Las pruebas fijan la decisión por perfil: no usan
 * WebGL ni el DOM.
 */
import { expect, test } from 'bun:test'
import {
  elegirCalidad,
  leerPerfil,
  type EntornoNavegador,
  type PerfilDispositivo,
} from './calidad-visor'

function perfil(valores: Partial<PerfilDispositivo> = {}): PerfilDispositivo {
  return {
    movil: false,
    nucleos: 16,
    memoriaGb: 32,
    movimientoReducido: false,
    pixelRatio: 2,
    ...valores,
  }
}

const ENTORNO: EntornoNavegador = {
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  maxTouchPoints: 0,
  hardwareConcurrency: 16,
  deviceMemory: 32,
  movimientoReducido: false,
  pixelRatio: 2,
}

test('un móvil baja a calidad mínima aunque tenga ocho núcleos', () => {
  const entorno = {
    ...ENTORNO,
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Mobile',
    maxTouchPoints: 5,
    hardwareConcurrency: 8,
    deviceMemory: 8,
  }
  const ajustes = elegirCalidad(leerPerfil(entorno))

  expect(ajustes.nivel).toBe('baja')
  expect(ajustes.antialias).toBe(false)
  expect(ajustes.entorno).toBe(false)
  expect(ajustes.cables).toBe(false)
  expect(ajustes.animaciones).toBe(false)
  expect(ajustes.limiteFps).toBe(30)
  expect(ajustes.pixelRatio).toBeLessThanOrEqual(1)
})

test('un escritorio de cuatro núcleos o cuatro GB baja a calidad mínima', () => {
  expect(elegirCalidad(perfil({ nucleos: 4, memoriaGb: 16 })).nivel).toBe('baja')
  expect(elegirCalidad(perfil({ nucleos: 16, memoriaGb: 4 })).nivel).toBe('baja')
})

test('un portátil promedio queda en calidad media', () => {
  const ajustes = elegirCalidad(perfil({ nucleos: 8, memoriaGb: 16, pixelRatio: 3 }))

  expect(ajustes.nivel).toBe('media')
  expect(ajustes.antialias).toBe(true)
  expect(ajustes.entorno).toBe(true)
  expect(ajustes.cables).toBe(true)
  expect(ajustes.animaciones).toBe(true)
  expect(ajustes.limiteFps).toBe(60)
  expect(ajustes.pixelRatio).toBe(1.5)
})

test('un equipo potente conserva la escena completa', () => {
  const ajustes = elegirCalidad(perfil({ pixelRatio: 3 }))

  expect(ajustes.nivel).toBe('alta')
  expect(ajustes.pixelRatio).toBe(2)
  expect(ajustes.antialias).toBe(true)
  expect(ajustes.entorno).toBe(true)
  expect(ajustes.cables).toBe(true)
  expect(ajustes.animaciones).toBe(true)
  expect(ajustes.limiteFps).toBe(60)
})

test('sin datos de hardware se elige media: la opción prudente', () => {
  const ajustes = elegirCalidad(perfil({ nucleos: null, memoriaGb: null }))

  expect(ajustes.nivel).toBe('media')
})

test('prefers-reduced-motion apaga animaciones sin bajar el nivel', () => {
  const ajustes = elegirCalidad(perfil({ movimientoReducido: true }))

  expect(ajustes.nivel).toBe('alta')
  expect(ajustes.animaciones).toBe(false)
})

test('iPadOS se detecta por Macintosh y pantalla táctil; un táctil Windows no', () => {
  const ipad = leerPerfil({
    ...ENTORNO,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    maxTouchPoints: 5,
  })
  const tactil = leerPerfil({
    ...ENTORNO,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    maxTouchPoints: 10,
  })

  expect(ipad.movil).toBe(true)
  expect(tactil.movil).toBe(false)
})

test('la densidad de píxeles nunca baja de 1 ni pasa el tope del nivel', () => {
  expect(elegirCalidad(perfil({ pixelRatio: 0.5 })).pixelRatio).toBe(1)
  expect(elegirCalidad(perfil({ nucleos: 4, pixelRatio: 3 })).pixelRatio).toBe(1)
  expect(elegirCalidad(perfil({ nucleos: 8, pixelRatio: 3 })).pixelRatio).toBe(1.5)
  expect(elegirCalidad(perfil({ nucleos: 16, pixelRatio: 3 })).pixelRatio).toBe(2)
})

test('los mapas de sombra quedan apagados en todos los niveles', () => {
  for (const nucleos of [16, 8, 4]) {
    expect(elegirCalidad(perfil({ nucleos })).sombras).toBe(false)
  }
})
