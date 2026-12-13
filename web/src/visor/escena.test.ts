import { expect, test } from 'bun:test'
import {
  ANGULO_VERTICAL,
  VISTAS_CAMARA,
  VISTA_INICIAL,
  ajustarEncuadre,
  distanciaEncuadre,
  distanciaSegura,
  encuadreTrasCambio,
  esVistaConjunto,
  limitesOrbita,
  mantenerCamaraFuera,
  margenCamara,
  mismaCaja,
  planosCamara,
  radioCaja,
  vistaCamara,
  type CajaEscena,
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

function normalizar(vector: readonly [number, number, number]): [number, number, number] {
  const largo = Math.hypot(vector[0], vector[1], vector[2])
  return [vector[0] / largo, vector[1] / largo, vector[2] / largo]
}

function producto(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** Comprueba que los ocho vértices de la caja entran en el frustum. */
function comprobarEncuadre(
  posicion: readonly [number, number, number],
  objetivo: readonly [number, number, number],
  aspecto: number,
  caja: CajaEscena = CAJA,
): void {
  const tanVertical = Math.tan((ANGULO_VERTICAL * Math.PI) / 360)
  const tanHorizontal = tanVertical * aspecto
  const adelante = normalizar([
    objetivo[0] - posicion[0],
    objetivo[1] - posicion[1],
    objetivo[2] - posicion[2],
  ])
  const derecha = normalizar([-adelante[2], 0, adelante[0]])
  const arriba: readonly [number, number, number] = [
    derecha[1] * adelante[2] - derecha[2] * adelante[1],
    derecha[2] * adelante[0] - derecha[0] * adelante[2],
    derecha[0] * adelante[1] - derecha[1] * adelante[0],
  ]
  for (const ix of [-1, 1]) {
    for (const iy of [-1, 1]) {
      for (const iz of [-1, 1]) {
        const relativa: readonly [number, number, number] = [
          caja.centro[0] + (ix * caja.tamano[0]) / 2 - posicion[0],
          caja.centro[1] + (iy * caja.tamano[1]) / 2 - posicion[1],
          caja.centro[2] + (iz * caja.tamano[2]) / 2 - posicion[2],
        ]
        const profundidad = producto(relativa, adelante)
        expect(profundidad).toBeGreaterThan(0)
        expect(Math.abs(producto(relativa, derecha)) / profundidad).toBeLessThanOrEqual(
          tanHorizontal + 1e-9,
        )
        expect(Math.abs(producto(relativa, arriba)) / profundidad).toBeLessThanOrEqual(
          tanVertical + 1e-9,
        )
      }
    }
  }
}

/** Altura máxima proyectada en unidades de medio lienzo. */
function ocupacionVertical(
  posicion: readonly [number, number, number],
  objetivo: readonly [number, number, number],
  caja: CajaEscena,
  angulo: number,
): number {
  const adelante = normalizar([
    objetivo[0] - posicion[0], objetivo[1] - posicion[1], objetivo[2] - posicion[2],
  ])
  const derecha = normalizar([-adelante[2], 0, adelante[0]])
  const arriba: readonly [number, number, number] = [
    derecha[1] * adelante[2] - derecha[2] * adelante[1],
    derecha[2] * adelante[0] - derecha[0] * adelante[2],
    derecha[0] * adelante[1] - derecha[1] * adelante[0],
  ]
  let maximo = 0
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const relativa: readonly [number, number, number] = [
      caja.centro[0] + x * caja.tamano[0] / 2 - posicion[0],
      caja.centro[1] + y * caja.tamano[1] / 2 - posicion[1],
      caja.centro[2] + z * caja.tamano[2] / 2 - posicion[2],
    ]
    maximo = Math.max(maximo, Math.abs(producto(relativa, arriba)) /
      (producto(relativa, adelante) * Math.tan(angulo * Math.PI / 360)))
  }
  return maximo
}

test('el montaje ocupa más pantalla que el encuadre original sin cortar esquinas', () => {
  // Referencia original: FOV 38°, distancia de ajuste 110.033956 cm para esta caja.
  const anterior = ocupacionVertical(
    normalizar([0.55, 0.4, 0.72]).map((valor) => valor * 110.0339564098309) as [number, number, number],
    CAJA.centro, CAJA, 38,
  )
  for (const caja of [CAJA, { centro: [3, -2, 4], tamano: [60, 70, 42] } as const]) {
    for (const aspecto of [0.45, 1, 1.6, 2.9]) {
      const vista = vistaCamara(VISTA_INICIAL, caja, aspecto)
      comprobarEncuadre(vista.posicion, vista.objetivo, aspecto, caja)
    }
  }
  const vista = vistaCamara(VISTA_INICIAL, CAJA, 1.6)
  expect(ocupacionVertical(vista.posicion, vista.objetivo, CAJA, ANGULO_VERTICAL))
    .toBeGreaterThan(anterior * 1.025)
})

/** Indica si un punto de la dirección está dentro de la caja ampliada. */
function dentroDeCaja(
  caja: CajaEscena,
  objetivo: readonly [number, number, number],
  direccion: readonly [number, number, number],
  avance: number,
  margen: number,
): boolean {
  const largo = Math.hypot(direccion[0], direccion[1], direccion[2])
  return [0, 1, 2].every((eje) => {
    const punto = objetivo[eje] + (direccion[eje] / largo) * avance
    return Math.abs(punto - caja.centro[eje]) <= Math.abs(caja.tamano[eje]) / 2 + margen + 1e-9
  })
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

test('las vistas de conjunto encuadran la caja completa en un lienzo ancho', () => {
  const aspecto = 2.9
  const tanVertical = Math.tan((ANGULO_VERTICAL * Math.PI) / 360)
  const tanHorizontal = tanVertical * aspecto
  for (const id of ['tres-cuartos', 'frontal', 'lateral', 'trasera'] as const) {
    const { posicion, objetivo } = vistaCamara(id, CAJA, aspecto)
    const adelante = normalizar([
      objetivo[0] - posicion[0],
      objetivo[1] - posicion[1],
      objetivo[2] - posicion[2],
    ])
    const derecha = normalizar([-adelante[2], 0, adelante[0]])
    const arriba: readonly [number, number, number] = [
      derecha[1] * adelante[2] - derecha[2] * adelante[1],
      derecha[2] * adelante[0] - derecha[0] * adelante[2],
      derecha[0] * adelante[1] - derecha[1] * adelante[0],
    ]
    for (const ix of [-1, 1]) {
      for (const iy of [-1, 1]) {
        for (const iz of [-1, 1]) {
          const relativa: readonly [number, number, number] = [
            (ix * CAJA.tamano[0]) / 2 - posicion[0],
            (iy * CAJA.tamano[1]) / 2 - posicion[1],
            (iz * CAJA.tamano[2]) / 2 - posicion[2],
          ]
          const profundidad = producto(relativa, adelante)
          expect(profundidad).toBeGreaterThan(0)
          expect(Math.abs(producto(relativa, derecha)) / profundidad).toBeLessThanOrEqual(
            tanHorizontal + 1e-9,
          )
          expect(Math.abs(producto(relativa, arriba)) / profundidad).toBeLessThanOrEqual(
            tanVertical + 1e-9,
          )
        }
      }
    }
  }
})

test('la vista inicial aprovecha el encuadre disponible sin recortar configuraciones', () => {
  const cajas: CajaEscena[] = [
    CAJA,
    { centro: [0, 0, 0], tamano: [12, 6, 8] },
    { centro: [3, -2, 4], tamano: [60, 70, 42] },
  ]
  for (const caja of cajas) {
    for (const aspecto of [0.45, 1, 1.6, 2.9]) {
      const vista = vistaCamara(VISTA_INICIAL, caja, aspecto)
      comprobarEncuadre(vista.posicion, vista.objetivo, aspecto, caja)
    }
  }
  const vista = vistaCamara(VISTA_INICIAL, CAJA, 1.6)
  expect(distancia(vista.posicion, vista.objetivo)).toBeLessThan(95)
})

test('el lienzo estrecho aleja la cámara y las cuatro vistas siguen encuadrando la caja', () => {
  for (const id of ['tres-cuartos', 'frontal', 'lateral', 'trasera'] as const) {
    const estrecho = vistaCamara(id, CAJA, 0.45)
    comprobarEncuadre(estrecho.posicion, estrecho.objetivo, 0.45)
    // Un lienzo ancho posterior no recorta lo que ya estaba en cuadro.
    comprobarEncuadre(estrecho.posicion, estrecho.objetivo, 3.2)
  }
  for (const id of ['tres-cuartos', 'frontal'] as const) {
    const estrecho = vistaCamara(id, CAJA, 0.45)
    const ancho = vistaCamara(id, CAJA, 3.2)
    expect(distancia(estrecho.posicion, estrecho.objetivo)).toBeGreaterThan(
      distancia(ancho.posicion, ancho.objetivo),
    )
  }
})

test('ajustarEncuadre corrige el resize estrecho sin tocar giro ni objetivo', () => {
  const objetivo = [12, -8, 5] as const
  const [ux, uy, uz] = normalizar([48, -32, 40])
  const posicion = [
    objetivo[0] + ux * 120,
    objetivo[1] + uy * 120,
    objetivo[2] + uz * 120,
  ] as const
  const inicial = distancia(posicion, objetivo)

  const estrecha = ajustarEncuadre(CAJA, objetivo, posicion, 0.45)
  expect(distancia(estrecha, objetivo)).toBeGreaterThan(inicial)
  expect(alineada(estrecha, posicion, objetivo)).toBe(true)
  comprobarEncuadre(estrecha, objetivo, 0.45)

  // Ya encuadra en ancho: la posición del usuario queda intacta.
  expect(ajustarEncuadre(CAJA, objetivo, posicion, 3.2)).toEqual([...posicion])
  expect(ajustarEncuadre(CAJA, objetivo, estrecha, 3.2)).toEqual([...estrecha])
})

test('solo las vistas generales se reencuadran al redimensionar', () => {
  for (const id of ['tres-cuartos', 'frontal', 'lateral', 'trasera'] as const) {
    expect(esVistaConjunto(id)).toBe(true)
  }
  for (const id of ['socket', 'gpu', 'ram', 'almacenamiento', 'cables'] as const) {
    expect(esVistaConjunto(id)).toBe(false)
  }
})

test('el encuadre es degenerado sin dirección o sin aspecto', () => {
  expect(distanciaEncuadre(CAJA, [0, 0, 0], [0, 0, 0], 2)).toBe(0)
  expect(distanciaEncuadre(CAJA, [0, 0, 0], [1, 0, 0], 0)).toBe(0)
  expect(distanciaEncuadre(CAJA, [0, 0, 0], [1, 0, 0], 1)).toBeGreaterThan(0)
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
  // La vista frontal se abre hacia el vidrio (+Z) para mostrar también el
  // interior; sigue dominando el eje frontal.
  expect(frontal[0]).toBeGreaterThan(frontal[2])
  expect(frontal[2]).toBeGreaterThan(10)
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

test('la distancia segura sale por la cara de cada eje', () => {
  const margen = margenCamara(CAJA)
  const centro = [0, 0, 0] as const
  expect(margen).toBeGreaterThan(0)
  expect(distanciaSegura(CAJA, centro, [1, 0, 0], margen)).toBeCloseTo(23.3 + margen, 5)
  expect(distanciaSegura(CAJA, centro, [0, 1, 0], margen)).toBeCloseTo(24.5 + margen, 5)
  expect(distanciaSegura(CAJA, centro, [0, 0, 1], margen)).toBeCloseTo(11.5 + margen, 5)
  expect(distanciaSegura(CAJA, centro, [-1, 0, 0], margen)).toBeCloseTo(23.3 + margen, 5)
  expect(distanciaSegura(CAJA, centro, [0, 0, 0], margen)).toBe(0)
})

test('las esquinas exigen más distancia que la mitad del eje más corto', () => {
  const margen = margenCamara(CAJA)
  const centro = [0, 0, 0] as const
  const esquina = [1, 1, 1] as const
  const diagonal = Math.hypot(1, 1, 1)
  const segura = distanciaSegura(CAJA, centro, esquina, margen)

  // La esquina corta la caja por el eje más corto (Z, 11.5 cm).
  expect(segura).toBeCloseTo((11.5 + margen) * diagonal, 5)
  expect(segura).toBeGreaterThan(limitesOrbita(CAJA).distanciaMinima)
  expect(dentroDeCaja(CAJA, centro, esquina, segura * 0.999, margen)).toBe(true)
  expect(dentroDeCaja(CAJA, centro, esquina, segura + 1e-2, margen)).toBe(false)
})

test('ninguna dirección de la órbita deja la cámara dentro de la caja', () => {
  const margen = margenCamara(CAJA)
  const centro = [0, 0, 0] as const
  for (let indicePolar = 1; indicePolar < 12; indicePolar += 1) {
    const polar = (Math.PI * indicePolar) / 12
    for (let indiceAzimut = 0; indiceAzimut < 12; indiceAzimut += 1) {
      const azimut = (Math.PI * 2 * indiceAzimut) / 12
      const direccion = [
        Math.sin(polar) * Math.cos(azimut),
        Math.cos(polar),
        Math.sin(polar) * Math.sin(azimut),
      ] as const

      const segura = distanciaSegura(CAJA, centro, direccion, margen)
      expect(segura).toBeGreaterThan(0)
      expect(dentroDeCaja(CAJA, centro, direccion, segura * 0.9, margen)).toBe(true)
      expect(dentroDeCaja(CAJA, centro, direccion, segura + 1e-2, margen)).toBe(false)
    }
  }
})

test('la distancia segura respeta objetivos desplazados de las vistas por zona', () => {
  const margen = margenCamara(CAJA)
  const objetivo = [-11.4, 10.2, -6.9] as const
  const direccion = [0.5, 0.08, 0.86] as const
  const base = 0.55 * radioCaja(CAJA)
  const segura = distanciaSegura(CAJA, objetivo, direccion, margen)

  expect(segura).toBeGreaterThan(base)
  expect(dentroDeCaja(CAJA, objetivo, direccion, segura * 0.999, margen)).toBe(true)
  expect(dentroDeCaja(CAJA, objetivo, direccion, segura + 1e-2, margen)).toBe(false)
})

/** Indica si la posición queda estrictamente fuera de la caja ampliada. */
function fueraDeCaja(
  caja: CajaEscena,
  posicion: readonly [number, number, number],
  margen: number,
  tolerancia = 1e-9,
): boolean {
  return [0, 1, 2].some((eje) => {
    const borde = Math.abs(caja.tamano[eje]) / 2 + margen + tolerancia
    return Math.abs(posicion[eje] - caja.centro[eje]) > borde
  })
}

/** Indica si la posición devuelta sigue sobre la recta desde el objetivo. */
function alineada(
  posicion: readonly [number, number, number],
  referencia: readonly [number, number, number],
  objetivo: readonly [number, number, number],
): boolean {
  const a = [
    posicion[0] - objetivo[0],
    posicion[1] - objetivo[1],
    posicion[2] - objetivo[2],
  ]
  const b = [
    referencia[0] - objetivo[0],
    referencia[1] - objetivo[1],
    referencia[2] - objetivo[2],
  ]
  const producto = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const largos = Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2])
  return largos > 0 && Math.abs(producto / largos - 1) < 1e-9
}

test('la posición devuelta queda fuera de la caja ampliada en todos los casos', () => {
  const margen = margenCamara(CAJA)
  const limites = limitesOrbita(CAJA)
  const casos = [
    { objetivo: [0, 0, 0], posicion: [5, 0, 0] },
    { objetivo: [0, 0, 0], posicion: [0, -5, 0] },
    { objetivo: [0, 0, 0], posicion: [0, 0, 4] },
    { objetivo: [0, 0, 0], posicion: [5, 5, 5] },
    { objetivo: [-11.4, 10.2, -6.9], posicion: [-12, 10.5, -6] },
    { objetivo: [9, -8, 4], posicion: [10, -9, 5] },
  ] as const

  for (const caso of casos) {
    const devuelta = mantenerCamaraFuera(CAJA, caso.objetivo, caso.posicion, margen)
    expect(devuelta.every((valor) => Number.isFinite(valor))).toBe(true)
    expect(fueraDeCaja(CAJA, devuelta, margen)).toBe(true)
    expect(alineada(devuelta, caso.posicion, caso.objetivo)).toBe(true)

    const inicial = distancia(caso.posicion, caso.objetivo)
    const lejania = distancia(devuelta, caso.objetivo)
    expect(lejania).toBeGreaterThanOrEqual(inicial - 1e-9)
    expect(lejania).toBeGreaterThanOrEqual(limites.distanciaMinima - 1e-9)
    expect(lejania).toBeLessThanOrEqual(limites.distanciaMaxima)
  }
})

test('una cámara ya exterior conserva su posición exacta', () => {
  const margen = margenCamara(CAJA)
  const objetivo = [9, -8, 4] as const
  const posicion = [40, -30, 20] as const
  expect(mantenerCamaraFuera(CAJA, objetivo, posicion, margen)).toEqual([...posicion])
})

test('la posición pegada al objetivo usa el vidrio y no se aleja sin control', () => {
  const margen = margenCamara(CAJA)
  const limites = limitesOrbita(CAJA)
  const devuelta = mantenerCamaraFuera(CAJA, [0, 0, 0], [0, 0, 0], margen)
  const lejania = distancia(devuelta, [0, 0, 0])

  expect(devuelta[0]).toBe(0)
  expect(devuelta[1]).toBe(0)
  expect(devuelta[2]).toBeGreaterThan(0)
  expect(fueraDeCaja(CAJA, devuelta, margen)).toBe(true)
  expect(lejania).toBeGreaterThanOrEqual(limites.distanciaMinima)
  expect(lejania).toBeLessThanOrEqual(limites.distanciaMaxima)
})

test('las cámaras predefinidas quedan fuera de la caja tras el margen', () => {
  const margen = margenCamara(CAJA)
  for (const vista of VISTAS_CAMARA) {
    const resuelta = vistaCamara(vista.id, CAJA)
    const direccion = [
      resuelta.posicion[0] - resuelta.objetivo[0],
      resuelta.posicion[1] - resuelta.objetivo[1],
      resuelta.posicion[2] - resuelta.objetivo[2],
    ] as const
    const avance = distancia(resuelta.posicion, resuelta.objetivo)
    expect(dentroDeCaja(CAJA, resuelta.objetivo, direccion, avance, margen / 2)).toBe(false)
  }
})

test('el gabinete que llega en un lote posterior reencuadra la cámara intacta', () => {
  const aspecto = 2.2
  const soloPiezas: CajaEscena = { centro: [0, 0, 0], tamano: [12, 6, 8] }
  const sinTocar = vistaCamara(VISTA_INICIAL, soloPiezas, aspecto)
  const trasLlegar = encuadreTrasCambio(
    CAJA,
    VISTA_INICIAL,
    aspecto,
    sinTocar.objetivo,
    sinTocar.posicion,
    false,
  )
  const completa = vistaCamara(VISTA_INICIAL, CAJA, aspecto)
  expect(trasLlegar).toEqual(completa)
  comprobarEncuadre(trasLlegar.posicion, trasLlegar.objetivo, aspecto)
})

test('el orden de llegada no cambia el encuadre final sin manipulación', () => {
  const aspecto = 1.6
  const gabinete: CajaEscena = { centro: [0, 0, 0], tamano: [46.6, 49, 23] }
  const soloPiezas: CajaEscena = { centro: [3, 1, -2], tamano: [12, 6, 8] }
  const directa = vistaCamara(VISTA_INICIAL, gabinete, aspecto)

  // Gabinete primero y piezas después: se mide la caja del gabinete.
  const primeroGabinete = encuadreTrasCambio(
    gabinete,
    VISTA_INICIAL,
    aspecto,
    [0, 0, 0],
    [0, 0, 0],
    false,
  )
  expect(primeroGabinete).toEqual(directa)

  // Piezas primero y gabinete después: el reencuadre coincide con el directo.
  const primeroPiezas = vistaCamara(VISTA_INICIAL, soloPiezas, aspecto)
  const despuesGabinete = encuadreTrasCambio(
    gabinete,
    VISTA_INICIAL,
    aspecto,
    primeroPiezas.objetivo,
    primeroPiezas.posicion,
    false,
  )
  expect(despuesGabinete).toEqual(directa)
})

test('un cambio de gabinete conserva giro y objetivo del usuario', () => {
  const objetivo = [4, -3, 2] as const
  const direccion = normalizar([1, 0.6, 0.8])
  const posicion = [
    objetivo[0] + direccion[0] * 20,
    objetivo[1] + direccion[1] * 20,
    objetivo[2] + direccion[2] * 20,
  ] as const

  // La caja nueva es más grande: se aleja sobre la misma recta y no se recorta.
  const resuelto = encuadreTrasCambio(CAJA, 'tres-cuartos', 1.2, objetivo, posicion, true)
  expect(resuelto.objetivo).toEqual(objetivo)
  expect(alineada(resuelto.posicion, posicion, objetivo)).toBe(true)
  expect(distancia(resuelto.posicion, objetivo)).toBeGreaterThan(
    distancia(posicion, objetivo),
  )
  comprobarEncuadre(resuelto.posicion, objetivo, 1.2)

  // La caja nueva ya entraba: la posición del usuario queda intacta.
  const lejos = [
    objetivo[0] + direccion[0] * 200,
    objetivo[1] + direccion[1] * 200,
    objetivo[2] + direccion[2] * 200,
  ] as const
  expect(encuadreTrasCambio(CAJA, 'tres-cuartos', 1.2, objetivo, lejos, true)).toEqual({
    posicion: lejos,
    objetivo,
  })
})

test('una vista por zona manipulada no se mueve al cambiar la caja', () => {
  const objetivo = [-11.4, 10.2, -6.9] as const
  const posicion = [-4, 14, 1] as const
  expect(encuadreTrasCambio(CAJA, 'socket', 1.5, objetivo, posicion, true)).toEqual({
    posicion,
    objetivo,
  })
})

test('mismaCaja ignora el ruido numérico y detecta cambios reales', () => {
  const conRuido: CajaEscena = {
    centro: [1e-9, -2e-9, 0],
    tamano: [CAJA.tamano[0] + 1e-5, CAJA.tamano[1], CAJA.tamano[2]],
  }
  expect(mismaCaja(CAJA, conRuido)).toBe(true)
  expect(mismaCaja(CAJA, { centro: [0, 0, 0], tamano: [12, 6, 8] })).toBe(false)
  expect(mismaCaja(CAJA, { centro: [0, 1, 0], tamano: CAJA.tamano })).toBe(false)
})

test('los límites de la órbita siguen a la caja real', () => {
  const pequena: CajaEscena = { centro: [0, 0, 0], tamano: [12, 6, 8] }
  const chicos = limitesOrbita(pequena)
  const grandes = limitesOrbita(CAJA)
  expect(grandes.distanciaMinima).toBeGreaterThan(chicos.distanciaMinima)
  expect(grandes.distanciaMaxima).toBeGreaterThan(chicos.distanciaMaxima)
  expect(planosCamara(CAJA).lejano).toBeGreaterThan(planosCamara(pequena).lejano)
})
