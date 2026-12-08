import { expect, test } from 'bun:test'
import {
  VISTAS_CAMARA,
  VISTA_INICIAL,
  limitesOrbita,
  planosCamara,
  radioCaja,
  vistaCamara,
  type VistaCamaraId,
} from './escena'

/** Caja aproximada del gabinete media torre, en centímetros. */
const CAJA = { centro: [0, 0, 0], tamano: [46.6, 49, 23] } as const

function distancia(
  posicion: readonly [number, number, number],
  objetivo: readonly [number, number, number],
): number {
  return Math.hypot(
    posicion[0] - objetivo[0],
    posicion[1] - objetivo[1],
    posicion[2] - objetivo[2],
  )
}

test('publica las nueve cámaras del spec con etiquetas en español', () => {
  expect(VISTAS_CAMARA.map((vista) => vista.etiqueta)).toEqual([
    '3/4',
    'Frontal',
    'Lateral',
    'Trasera',
    'Socket',
    'GPU',
    'RAM',
    'Almacenamiento',
    'Cables',
  ])
  expect(VISTAS_CAMARA.some((vista) => vista.id === VISTA_INICIAL)).toBe(true)
})

test('cada cámara queda dentro de los límites de la órbita', () => {
  const limites = limitesOrbita(CAJA)
  for (const vista of VISTAS_CAMARA) {
    const resuelta = vistaCamara(vista.id, CAJA)
    const lejania = distancia(resuelta.posicion, resuelta.objetivo)
    expect(Number.isFinite(lejania)).toBe(true)
    expect(lejania).toBeGreaterThanOrEqual(limites.distanciaMinima - 1e-6)
    expect(lejania).toBeLessThanOrEqual(limites.distanciaMaxima)
  }
})

test('las vistas de conjunto miran al centro de la escena', () => {
  for (const id of ['tres-cuartos', 'frontal', 'lateral', 'trasera'] as const) {
    const { objetivo } = vistaCamara(id, CAJA)
    expect(distancia(objetivo, [0, 0, 0])).toBeLessThan(1e-6)
  }
})

test('las vistas por zona apuntan a su zona y no al centro', () => {
  for (const id of ['socket', 'gpu', 'ram', 'almacenamiento', 'cables'] as const) {
    const { objetivo } = vistaCamara(id, CAJA)
    expect(distancia(objetivo, [0, 0, 0])).toBeGreaterThan(1)
  }
})

test('frontal, lateral y trasera miran desde lados distintos', () => {
  const frontal = vistaCamara('frontal', CAJA).posicion
  const lateral = vistaCamara('lateral', CAJA).posicion
  const trasera = vistaCamara('trasera', CAJA).posicion

  expect(frontal[0]).toBeGreaterThan(30)
  expect(Math.abs(frontal[2])).toBeLessThan(10)
  expect(lateral[2]).toBeGreaterThan(30)
  expect(trasera[0]).toBeLessThan(-30)
})

test('ninguna vista repite posición y la órbita tiene límites sanos', () => {
  const posiciones = VISTAS_CAMARA.map((vista) => {
    const id: VistaCamaraId = vista.id
    return vistaCamara(id, CAJA).posicion.join(',')
  })
  expect(new Set(posiciones).size).toBe(VISTAS_CAMARA.length)

  const limites = limitesOrbita(CAJA)
  expect(limites.distanciaMinima).toBeGreaterThan(0)
  expect(limites.distanciaMinima).toBeLessThan(limites.distanciaMaxima)
  expect(limites.anguloPolarMinimo).toBeGreaterThan(0)
  expect(limites.anguloPolarMaximo).toBeLessThan(Math.PI)
})

test('el radio y los planos de recorte escalan con la caja', () => {
  expect(radioCaja(CAJA)).toBeCloseTo(Math.hypot(46.6, 49, 23) / 2, 5)
  expect(radioCaja({ centro: [0, 0, 0], tamano: [0, 0, 0] })).toBe(1)

  const planos = planosCamara(CAJA)
  expect(planos.cercano).toBeGreaterThan(0)
  expect(planos.lejano).toBeGreaterThan(planos.cercano)
})
