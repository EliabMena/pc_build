/**
 * Geometría de la escena base del visor (spec 4.2).
 *
 * Módulo sin dependencias de `three` ni del DOM: solo calcula cajas, límites de
 * órbita y posiciones de cámara. El gabinete se centra en el origen y las
 * cámaras predefinidas se resuelven con fracciones de su caja envolvente, para
 * que la escena funcione igual en cualquier tamaño de lienzo.
 *
 * Marco del gabinete (paquete de modelos): X = profundidad (frente en +X,
 * trasera en -X), Y = alto, Z = ancho (vidrio en +Z). Las vistas por zona toman
 * como referencia el prototipo de `modelos/referencia/` y el diseño del
 * gabinete media torre; describen zonas de la escena, no datos de piezas.
 */

/** Caja envolvente de la escena, en centímetros. */
export interface CajaEscena {
  centro: readonly [number, number, number]
  tamano: readonly [number, number, number]
}

/** Identificador de una cámara predefinida. */
export const VISTAS_CAMARA = [
  { id: 'tres-cuartos', etiqueta: '3/4' },
  { id: 'frontal', etiqueta: 'Frontal' },
  { id: 'lateral', etiqueta: 'Lateral' },
  { id: 'trasera', etiqueta: 'Trasera' },
  { id: 'socket', etiqueta: 'Socket' },
  { id: 'gpu', etiqueta: 'GPU' },
  { id: 'ram', etiqueta: 'RAM' },
  { id: 'almacenamiento', etiqueta: 'Almacenamiento' },
  { id: 'cables', etiqueta: 'Cables' },
] as const satisfies readonly { id: string; etiqueta: string }[]

/** Identificador válido de cámara predefinida. */
export type VistaCamaraId = (typeof VISTAS_CAMARA)[number]['id']

/** Cámara que se muestra al abrir la escena. */
export const VISTA_INICIAL: VistaCamaraId = 'tres-cuartos'

interface DefinicionVista {
  /** Dirección desde el objetivo hacia la cámara; se normaliza. */
  direccion: readonly [number, number, number]
  /** Distancia al objetivo, como fracción del radio de la caja. */
  distancia: number
  /** Objetivo, como desplazamiento por unidad de semitamaño de la caja. */
  objetivo?: readonly [number, number, number]
  /** Vista de conjunto: la cámara se aleja hasta que la caja entra completa. */
  conjunto?: boolean
}

/** Campo de visión vertical del visor, en grados. */
export const ANGULO_VERTICAL = 38

/** Holgura del encuadre de conjunto sobre el borde proyectado. */
const MARGEN_ENCUADRE = 1.06

const DEFINICIONES: Record<VistaCamaraId, DefinicionVista> = {
  'tres-cuartos': { direccion: [0.55, 0.4, 0.72], distancia: 1.75, conjunto: true },
  frontal: { direccion: [1, 0.06, 0.35], distancia: 1.7, conjunto: true },
  lateral: { direccion: [0.05, 0.06, 1], distancia: 1.65, conjunto: true },
  trasera: { direccion: [-1, 0.08, 0.14], distancia: 1.7, conjunto: true },
  socket: { direccion: [0.5, 0.08, 0.86], distancia: 0.55, objetivo: [-0.489, 0.416, -0.6] },
  gpu: { direccion: [0.72, -0.42, 0.55], distancia: 0.6, objetivo: [-0.339, -0.135, -0.122] },
  ram: { direccion: [0.7, 0.12, 0.7], distancia: 0.55, objetivo: [-0.189, 0.416, -0.426] },
  almacenamiento: { direccion: [0.75, -0.28, 0.6], distancia: 0.6, objetivo: [-0.339, -0.257, -0.252] },
  cables: { direccion: [0.65, 0.35, 0.68], distancia: 0.6, objetivo: [-0.296, 0.396, -0.687] },
}

/**
 * Indica si la vista encuadra la caja completa. Las vistas de conjunto se
 * reajustan al cambiar el tamaño del lienzo; las de zona conservan su encuadre
 * porque apuntan a una pieza concreta.
 */
export function esVistaConjunto(id: VistaCamaraId): boolean {
  return DEFINICIONES[id].conjunto === true
}

/** Posición y objetivo resueltos de una cámara. */
export interface VistaResuelta {
  posicion: readonly [number, number, number]
  objetivo: readonly [number, number, number]
}

/** Límites de la cámara orbital. */
export interface LimitesOrbita {
  distanciaMinima: number
  distanciaMaxima: number
  anguloPolarMinimo: number
  anguloPolarMaximo: number
}

/** Radio de la esfera que envuelve la caja; nunca menor que 1 cm. */
export function radioCaja(caja: CajaEscena): number {
  const [x, y, z] = caja.tamano
  return Math.max(Math.hypot(x, y, z) / 2, 1)
}

/**
 * Margen de separación entre la cámara y la caja para no cortar la geometría.
 */
export function margenCamara(caja: CajaEscena): number {
  return Math.max(radioCaja(caja) * 0.05, 0.5)
}

/**
 * Distancia mínima para que la cámara quede fuera de la caja ampliada por
 * `margen`, medida desde `objetivo` en la dirección dada. Recorre los tres ejes
 * y se queda con la salida más restrictiva: así ninguna dirección atraviesa
 * caras ni esquinas. Es la distancia exacta al borde, sin holgura extra; la
 * separación para quedar estrictamente fuera la añade `separacionCamara`.
 * Devuelve 0 si la dirección es degenerada o si el objetivo ya está fuera y la
 * dirección se aleja de la caja.
 */
export function distanciaSegura(
  caja: CajaEscena,
  objetivo: readonly [number, number, number],
  direccion: readonly [number, number, number],
  margen: number,
): number {
  const largo = Math.hypot(direccion[0], direccion[1], direccion[2])
  if (!Number.isFinite(largo) || largo < 1e-6) {
    return 0
  }
  const holgura = Math.max(margen, 0)
  let entrada = Number.NEGATIVE_INFINITY
  let salida = Number.POSITIVE_INFINITY
  for (let eje = 0; eje < 3; eje += 1) {
    const componente = direccion[eje] / largo
    const mitad = Math.abs(caja.tamano[eje]) / 2 + holgura
    const origen = objetivo[eje] - caja.centro[eje]
    if (Math.abs(componente) < 1e-9) {
      if (Math.abs(origen) > mitad) {
        return 0
      }
      continue
    }
    const primero = (-mitad - origen) / componente
    const segundo = (mitad - origen) / componente
    entrada = Math.max(entrada, Math.min(primero, segundo))
    salida = Math.min(salida, Math.max(primero, segundo))
  }
  if (entrada > salida || salida < 0) return 0
  return Number.isFinite(salida) ? salida : 0
}

/**
 * Holgura adicional para que la cámara quede estrictamente fuera del borde
 * ampliado, no exactamente encima. Escala con la caja y es finita.
 */
export function separacionCamara(caja: CajaEscena): number {
  return Math.max(radioCaja(caja) * 1e-3, 1e-3)
}

/**
 * Proyecta la posición hacia fuera de la caja ampliada por `margen`, sobre la
 * misma recta desde `objetivo`, y le añade `separacionCamara`. Si la posición
 * ya está fuera con holgura, la devuelve intacta. Una posición pegada al
 * objetivo (dirección degenerada) usa +Z (el vidrio) como referencia y queda a
 * distancia finita, dentro de los límites de la órbita.
 */
export function mantenerCamaraFuera(
  caja: CajaEscena,
  objetivo: readonly [number, number, number],
  posicion: readonly [number, number, number],
  margen: number,
): [number, number, number] {
  const separacion = separacionCamara(caja)
  const direccion: [number, number, number] = [
    posicion[0] - objetivo[0],
    posicion[1] - objetivo[1],
    posicion[2] - objetivo[2],
  ]
  const actual = Math.hypot(direccion[0], direccion[1], direccion[2])
  if (!Number.isFinite(actual)) return [...posicion]
  if (actual < 1e-6) {
    const referencia: [number, number, number] = [0, 0, 1]
    const distancia =
      Math.max(
        distanciaSegura(caja, objetivo, referencia, margen),
        limitesOrbita(caja).distanciaMinima,
      ) + separacion
    return [
      objetivo[0] + referencia[0] * distancia,
      objetivo[1] + referencia[1] * distancia,
      objetivo[2] + referencia[2] * distancia,
    ]
  }
  const requerida = distanciaSegura(caja, objetivo, direccion, margen)
  if (!Number.isFinite(requerida)) return [...posicion]
  const destino = Math.max(requerida, limitesOrbita(caja).distanciaMinima) + separacion
  if (actual >= destino) return [...posicion]
  const factor = destino / actual
  return [
    objetivo[0] + direccion[0] * factor,
    objetivo[1] + direccion[1] * factor,
    objetivo[2] + direccion[2] * factor,
  ]
}

/**
 * Límites de órbita que evitan entrar en la caja y alejarse sin control.
 * `distanciaMinima` es el piso para cualquier dirección; la comprobación por
 * dirección corre a cargo de `distanciaSegura`. El giro vertical se corta antes
 * de pasar por debajo de la escena.
 */
export function limitesOrbita(caja: CajaEscena): LimitesOrbita {
  const radio = radioCaja(caja)
  const mitadMenor = Math.min(...caja.tamano.map((valor) => Math.abs(valor))) / 2
  return {
    distanciaMinima: Math.max(mitadMenor + margenCamara(caja), radio * 0.3),
    distanciaMaxima: radio * 4,
    anguloPolarMinimo: Math.PI * 0.05,
    anguloPolarMaximo: Math.PI * 0.85,
  }
}

/**
 * Distancia mínima para que los ocho vértices de la caja queden dentro del
 * frustum, dada la dirección de la cámara y el aspecto del lienzo. Proyecta
 * cada vértice en los ejes de pantalla y despeja la distancia que lo deja en
 * el borde; el vértice más cercano suele mandar porque se ve más grande.
 */
export function distanciaEncuadre(
  caja: CajaEscena,
  objetivo: readonly [number, number, number],
  direccion: readonly [number, number, number],
  aspecto: number,
): number {
  const largo = Math.hypot(direccion[0], direccion[1], direccion[2])
  if (!Number.isFinite(largo) || largo < 1e-6 || !Number.isFinite(aspecto) || aspecto <= 0) {
    return 0
  }
  const d: readonly [number, number, number] = [
    direccion[0] / largo,
    direccion[1] / largo,
    direccion[2] / largo,
  ]
  const adelante: readonly [number, number, number] = [-d[0], -d[1], -d[2]]
  const mundialArriba: readonly [number, number, number] = [0, 1, 0]
  const derecha = normalizar([
    adelante[1] * mundialArriba[2] - adelante[2] * mundialArriba[1],
    adelante[2] * mundialArriba[0] - adelante[0] * mundialArriba[2],
    adelante[0] * mundialArriba[1] - adelante[1] * mundialArriba[0],
  ])
  const arriba = normalizar([
    derecha[1] * adelante[2] - derecha[2] * adelante[1],
    derecha[2] * adelante[0] - derecha[0] * adelante[2],
    derecha[0] * adelante[1] - derecha[1] * adelante[0],
  ])
  const tanVertical = Math.tan((ANGULO_VERTICAL * Math.PI) / 360)
  const tanHorizontal = tanVertical * aspecto
  const mitades = caja.tamano.map((valor) => Math.abs(valor) / 2)
  let distancia = 0
  for (const ix of [-1, 1]) {
    for (const iy of [-1, 1]) {
      for (const iz of [-1, 1]) {
        const relativa: readonly [number, number, number] = [
          caja.centro[0] + ix * mitades[0] - objetivo[0],
          caja.centro[1] + iy * mitades[1] - objetivo[1],
          caja.centro[2] + iz * mitades[2] - objetivo[2],
        ]
        const profundidad =
          relativa[0] * adelante[0] + relativa[1] * adelante[1] + relativa[2] * adelante[2]
        const horizontal = Math.abs(
          relativa[0] * derecha[0] + relativa[1] * derecha[1] + relativa[2] * derecha[2],
        )
        const vertical = Math.abs(
          relativa[0] * arriba[0] + relativa[1] * arriba[1] + relativa[2] * arriba[2],
        )
        distancia = Math.max(
          distancia,
          horizontal / tanHorizontal - profundidad,
          vertical / tanVertical - profundidad,
        )
      }
    }
  }
  return Math.max(distancia, 0) * MARGEN_ENCUADRE
}

function normalizar(vector: readonly [number, number, number]): [number, number, number] {
  const largo = Math.hypot(vector[0], vector[1], vector[2])
  if (largo < 1e-9) return [1, 0, 0]
  return [vector[0] / largo, vector[1] / largo, vector[2] / largo]
}

/**
 * Corrige el encuadre tras un cambio de tamaño del lienzo sin tocar el giro ni
 * el objetivo elegidos por el usuario: si la caja se recorta, aleja la cámara
 * sobre la misma recta objetivo→cámara. Nunca la acerca, así que un zoom manual
 * previo no se pierde mientras siga entrando en cuadro. Si el encuadre ya
 * contiene la caja, devuelve la posición intacta.
 */
export function ajustarEncuadre(
  caja: CajaEscena,
  objetivo: readonly [number, number, number],
  posicion: readonly [number, number, number],
  aspecto: number,
): [number, number, number] {
  const direccion: [number, number, number] = [
    posicion[0] - objetivo[0],
    posicion[1] - objetivo[1],
    posicion[2] - objetivo[2],
  ]
  const actual = Math.hypot(direccion[0], direccion[1], direccion[2])
  if (!Number.isFinite(actual) || actual < 1e-6) return [...posicion]
  const requerida = distanciaEncuadre(caja, objetivo, direccion, aspecto)
  if (!Number.isFinite(requerida) || requerida <= actual) return [...posicion]
  const factor = requerida / actual
  return [
    objetivo[0] + direccion[0] * factor,
    objetivo[1] + direccion[1] * factor,
    objetivo[2] + direccion[2] * factor,
  ]
}

/** Indica si dos cajas de escena son la misma dentro de una tolerancia. */
export function mismaCaja(a: CajaEscena, b: CajaEscena, tolerancia = 1e-4): boolean {
  const igual = (uno: number, otro: number): boolean =>
    Math.abs(uno - otro) <= tolerancia * Math.max(1, Math.abs(uno), Math.abs(otro))
  return (
    a.centro.every((valor, eje) => igual(valor, b.centro[eje])) &&
    a.tamano.every((valor, eje) => igual(valor, b.tamano[eje]))
  )
}

/** Cámara resuelta tras cambiar la caja real de la escena. */
export interface EncuadreTrasCambio {
  posicion: readonly [number, number, number]
  objetivo: readonly [number, number, number]
}

/**
 * Resuelve la cámara cuando la caja real de la escena cambia (por ejemplo, al
 * llegar el gabinete en un lote posterior al resto de las piezas).
 *
 * - Sin manipulación del usuario: se aplica la vista actual con la caja nueva,
 *   así el encuadre inicial siempre corresponde a la escena completa.
 * - Con manipulación y vista de conjunto: se conservan giro y objetivo; la
 *   cámara solo se aleja si la caja nueva no entra en cuadro.
 * - Con manipulación y vista por zona: la cámara no se toca.
 */
export function encuadreTrasCambio(
  caja: CajaEscena,
  vista: VistaCamaraId,
  aspecto: number,
  objetivo: readonly [number, number, number],
  posicion: readonly [number, number, number],
  interactuado: boolean,
): EncuadreTrasCambio {
  if (!interactuado) {
    return vistaCamara(vista, caja, aspecto)
  }
  if (!esVistaConjunto(vista)) {
    return { posicion, objetivo }
  }
  return { posicion: ajustarEncuadre(caja, objetivo, posicion, aspecto), objetivo }
}

/**
 * Resuelve la posición y el objetivo de una cámara predefinida. `aspecto` es
 * el del lienzo; las vistas de conjunto lo usan para encuadrar la caja entera.
 */
export function vistaCamara(
  id: VistaCamaraId,
  caja: CajaEscena,
  aspecto = 1,
): VistaResuelta {
  const definicion = DEFINICIONES[id]
  const radio = radioCaja(caja)
  const desplazamiento = definicion.objetivo ?? [0, 0, 0]
  const objetivo: readonly [number, number, number] = [
    caja.centro[0] + (desplazamiento[0] * caja.tamano[0]) / 2,
    caja.centro[1] + (desplazamiento[1] * caja.tamano[1]) / 2,
    caja.centro[2] + (desplazamiento[2] * caja.tamano[2]) / 2,
  ]
  const [dx, dy, dz] = definicion.direccion
  const largo = Math.hypot(dx, dy, dz) || 1
  const limites = limitesOrbita(caja)
  const segura = distanciaSegura(caja, objetivo, definicion.direccion, margenCamara(caja))
  const encuadre = definicion.conjunto
    ? distanciaEncuadre(caja, objetivo, definicion.direccion, aspecto)
    : 0
  const distancia = Math.max(
    definicion.distancia * radio,
    encuadre,
    limites.distanciaMinima,
    segura + separacionCamara(caja),
  )
  return {
    objetivo,
    posicion: [
      objetivo[0] + (dx / largo) * distancia,
      objetivo[1] + (dy / largo) * distancia,
      objetivo[2] + (dz / largo) * distancia,
    ],
  }
}

/** Planos de recorte de la cámara, ajustados al tamaño de la caja. */
export function planosCamara(caja: CajaEscena): { cercano: number; lejano: number } {
  const radio = radioCaja(caja)
  return { cercano: Math.max(radio / 100, 0.05), lejano: radio * 20 }
}
