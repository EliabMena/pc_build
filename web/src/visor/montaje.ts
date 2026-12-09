/**
 * Colocación geométrica de las piezas del visor (spec 4.3).
 *
 * Separa el cálculo de anclajes y superficies del renderizador: recibe los
 * modelos ya cargados y los deja en el espacio del grupo de montaje. No dibuja
 * ni decide compatibilidad; solo aplica las posiciones que el paquete de
 * modelos expone o, cuando no hay anclaje, el respaldo del gabinete.
 *
 * Las superficies se leen de la geometría real del gabinete y de la placa
 * cuando el modelo las nombra. Así una unidad de 2.5" apoya en la cubierta de
 * la fuente y un cooler apoya en la tapa del CPU, sin hundirse en ellos.
 *
 * Las unidades SATA se reparten con la huella real de cada modelo, no con una
 * separación fija: un disco de 3.5" ocupa más que uno de 2.5" y ambos deben
 * quedar dentro de la cubierta sin solaparse.
 */
import * as THREE from 'three'
import { colocarEnAnclaje, puntoDeModeloEnEspacio } from './anclajes'
import type { ModeloCargado } from './carga'
import { identificadorPieza, nombreAnclaRam } from './configuracion'
import { aplicarDimensiones } from './dimensiones'

/**
 * Anclajes de respaldo, en coordenadas del gabinete. Se usan solo si falta la
 * placa madre o el paquete no expone el anclaje; así ninguna pieza elegida
 * queda fuera de la escena. Son posiciones de montaje, no datos de piezas.
 */
export const ANCLAJES_POR_DEFECTO = {
  cpu: [-1.5, 8.5, 0.42] as const,
  gpu: [-2.6, 8.9, 0.735] as const,
  ram: (ranura: number): readonly [number, number, number] => [4.3 + ranura * 1.2, 8.5, 0.365],
  psu: [-4.75, -19.8, 7.9] as const,
}

/** Cara superior de la placa, donde se apoyan las tarjetas M.2. */
export const SUPERFICIE_PLACA = 0.09

/** Techo de la cubierta de la fuente, si el gabinete no lo declara por nombre. */
export const SUPERFICIE_BAHIA = -15.4

/** Nombre del techo de la cubierta de la fuente en el paquete de modelos. */
const TECHO_BAHIA = 'shroud_top'

/** Altura de la tapa del CPU sobre el anclaje, si no hay CPU que medir. */
const ALTURA_CPU_POR_DEFECTO = 0.4

/** Posiciones de las ranuras M.2 sobre la placa (x, y). */
export const RANURAS_M2: readonly (readonly [number, number])[] = [
  [-0.3, -3.2],
  [-0.3, 2.9],
  [-0.3, -9.0],
  [-0.3, -13.0],
]

/** Separación mínima entre unidades SATA, en centímetros. */
export const SEPARACION_BAHIAS = 0.2

/** Margen desde el borde de la cubierta, en centímetros. */
export const MARGEN_BAHIAS = 0.2

/** Separación mínima entre tarjetas montadas en la placa, en centímetros. */
export const SEPARACION_TARJETAS = 0.2

/** Margen desde el borde de la placa, en centímetros. */
export const MARGEN_TARJETAS = 0.2

/** Huella de la placa cuando no hay modelo que medir (ATX de referencia). */
export const AREA_PLACA_POR_DEFECTO = {
  minX: -12.2,
  maxX: 12.2,
  minY: -15.25,
  maxY: 15.25,
} as const

/** Huella en el plano de la placa, en centímetros. */
export interface AreaPlaca {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** Punto en el espacio del grupo de montaje. */
type Punto = readonly [number, number, number]

/** Huella de la cubierta de la fuente, en coordenadas del grupo de montaje. */
export interface EspacioBahias {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  superficieY: number
}

/** Reparto de las unidades SATA sobre la cubierta. */
export interface RepartoBahiAS {
  /** Posición por unidad, en el orden recibido; `null` cuando no cabe. */
  posiciones: readonly (Punto | null)[]
  /** Unidades que no caben en la huella de la cubierta. */
  sinColocar: number
}

/** Reparto de las tarjetas montadas en la placa (M.2 y mSATA mixtos). */
export interface RepartoPlaca {
  /** Posición por tarjeta, en el orden recibido; `null` cuando no cabe. */
  posiciones: readonly (Punto | null)[]
  /** Tarjetas que no caben sin repetir ranura ni solaparse. */
  sinColocar: number
}

/** Conteo de unidades dibujadas y descartadas de un grupo. */
export interface ConteoUnidades {
  total: number
  colocadas: number
  sinColocar: number
}

/** Resultado del montaje; el visor decide qué hacer con las unidades sobrantes. */
export interface ResultadoMontaje {
  bahias: ConteoUnidades
  tarjetas: ConteoUnidades
  /** Identidades colocadas en el grupo tras el reparto. */
  admitidas: ReadonlySet<string>
  /** Identidades que el reparto descartó por falta de sitio o ranura. */
  rechazadas: ReadonlySet<string>
}

/** Huella de la cubierta cuando el gabinete no la expone por nombre. */
const HUELLA_BAHIA_POR_DEFECTO: Omit<EspacioBahias, 'superficieY'> = {
  minX: -12.8,
  maxX: 26.5,
  minZ: -3.0,
  maxZ: 19.1,
}

/** Giro de los módulos de RAM: largo en Y, altura en Z, grosor en X. */
export const BASE_RAM = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0),
  ),
)

/**
 * Monta gabinete, placa y piezas en `grupo`.
 *
 * Los modelos entran en el grupo; el llamador centra la escena después. El CPU
 * se coloca antes que el resto para medir su tapa real: el cooler comparte su
 * anclaje y debe apoyar en esa tapa, no en una altura fija. Sin CPU se conserva
 * la separación de respaldo.
 */
export function montarPiezas(
  cargados: readonly ModeloCargado[],
  grupo: THREE.Group,
): ResultadoMontaje {
  const admitidas = new Set<string>()
  const rechazadas = new Set<string>()
  // Medidas reales del catálogo (spec 4.5): escalan el modelo antes de leer
  // anclajes y superficies. Se aplican siempre de forma absoluta, así repetir
  // el montaje no acumula escalas.
  for (const cargado of cargados) {
    aplicarDimensiones(cargado.modelo, cargado.pieza.categoria, cargado.pieza.dimensiones)
    if (typeof cargado.pieza.componenteId === 'number') {
      cargado.modelo.userData.visor_componente_id = cargado.pieza.componenteId
    } else {
      delete cargado.modelo.userData.visor_componente_id
    }
  }
  const gabinete = cargados.find((cargado) => cargado.pieza.anclaje.tipo === 'gabinete')
  const placa = cargados.find((cargado) => cargado.pieza.anclaje.tipo === 'placa')
  if (gabinete !== undefined) {
    grupo.add(gabinete.modelo)
    admitidas.add(identificadorPieza(gabinete.pieza))
  }
  if (placa !== undefined) {
    grupo.add(placa.modelo)
    admitidas.add(identificadorPieza(placa.pieza))
  }

  const anclaFuente = (): readonly [number, number, number] => {
    const anclajes = (gabinete?.modelo.userData as { anchors?: { psu?: number[] } } | undefined)
      ?.anchors
    const psu = anclajes?.psu
    const punto =
      psu !== undefined && psu.length === 3
        ? puntoDeModeloEnEspacio(
            gabinete?.modelo,
            [psu[0] ?? 0, psu[1] ?? 0, psu[2] ?? 0],
            grupo,
          )
        : null
    return punto === null
      ? ANCLAJES_POR_DEFECTO.psu
      : [punto.x, punto.y, punto.z]
  }

  const espacioBahias = leerEspacioBahias(gabinete?.modelo, grupo)
  const bahiasCargadas = cargados.filter(
    (cargado) => cargado.pieza.anclaje.tipo === 'sata',
  )
  const reparto = repartirBahiAS(
    bahiasCargadas.map((cargado) => cargado.modelo),
    espacioBahias,
  )
  const posicionBahia = new Map<number, Punto>()
  for (let indice = 0; indice < bahiasCargadas.length; indice += 1) {
    const anclaje = bahiasCargadas[indice]!.pieza.anclaje
    const posicion = reparto.posiciones[indice]
    if (anclaje.tipo === 'sata' && posicion !== null && posicion !== undefined) {
      posicionBahia.set(anclaje.indice, posicion)
    }
  }

  // Las tarjetas de placa (M.2 y mSATA) comparten las ranuras del modelo. Se
  // reparten con su huella real para no apilar una sobre otra ni repetir ranura.
  const tarjetasCargadas = cargados.filter((cargado) => cargado.pieza.anclaje.tipo === 'm2')
  const repartoPlaca = repartirTarjetas(
    tarjetasCargadas.map((cargado) => cargado.modelo),
    leerAreaPlaca(placa?.modelo),
  )
  const posicionTarjeta = new Map<number, Punto>()
  for (let indice = 0; indice < tarjetasCargadas.length; indice += 1) {
    const anclaje = tarjetasCargadas[indice]!.pieza.anclaje
    const posicion = repartoPlaca.posiciones[indice]
    if (anclaje.tipo === 'm2' && posicion !== null && posicion !== undefined) {
      posicionTarjeta.set(anclaje.indice, posicion)
    }
  }

  // El CPU va primero: el cooler necesita la altura real de su tapa.
  let alturaCpu: number | null = null
  for (const cargado of cargados) {
    if (cargado.pieza.categoria !== 'cpu') {
      continue
    }
    colocarCpu(cargado.modelo, placa?.modelo, grupo)
    grupo.add(cargado.modelo)
    admitidas.add(identificadorPieza(cargado.pieza))
    const tapa = cajaLocal(cargado.modelo).max.z
    alturaCpu = Math.max(alturaCpu ?? Number.NEGATIVE_INFINITY, tapa)
  }

  for (const cargado of cargados) {
    if (
      cargado.pieza.anclaje.tipo === 'gabinete' ||
      cargado.pieza.anclaje.tipo === 'placa' ||
      cargado.pieza.categoria === 'cpu'
    ) {
      continue
    }
    const anclaje = cargado.pieza.anclaje
    const modelo = cargado.modelo
    switch (anclaje.tipo) {
      case 'cpu': {
        colocarCooler(modelo, placa?.modelo, grupo, alturaCpu)
        break
      }
      case 'gpu': {
        if (!colocarEnAnclaje(modelo, placa?.modelo, 'anchor_gpu', grupo, [0, 0, -0.55])) {
          const base = ANCLAJES_POR_DEFECTO.gpu
          modelo.position.set(base[0], base[1], base[2] - 0.55)
        }
        // El exceso lo calcula el validador (holgura negativa) y la API lo
        // describe como lo que la GPU sobresale del gabinete. La referencia es
        // el frente físico medido en la geometría real del gabinete, no el
        // límite nominal de su `max_gpu_mm`: ese límite reserva espacio para
        // los ventiladores frontales y queda detrás del panel. Ambas cajas se
        // miden en el espacio del grupo para que una traslación, giro o escala
        // del gabinete o del grupo no deje la referencia en otro sitio. Sin
        // gabinete o sin geometría válida no se inventa posición ni exceso.
        const exceso = cargado.pieza.excesoGpuMm
        if (
          typeof exceso === 'number' &&
          Number.isFinite(exceso) &&
          exceso > 0 &&
          gabinete !== undefined
        ) {
          const cajaGabinete = cajaEnEspacio(gabinete.modelo, grupo)
          const cajaGpu = cajaEnPosePropia(modelo)
          if (
            !cajaGabinete.isEmpty() &&
            !cajaGpu.isEmpty() &&
            Number.isFinite(cajaGabinete.max.x) &&
            Number.isFinite(cajaGpu.max.x)
          ) {
            modelo.position.x += cajaGabinete.max.x + exceso / 10 - cajaGpu.max.x
          }
        }
        break
      }
      case 'ram': {
        const nombre = nombreAnclaRam(anclaje.ranura)
        const colocado = colocarEnAnclaje(
          modelo,
          placa?.modelo,
          nombre,
          grupo,
          [0, 0, -0.62],
          BASE_RAM,
        )
        if (!colocado) {
          const base = ANCLAJES_POR_DEFECTO.ram(anclaje.ranura)
          modelo.quaternion.copy(BASE_RAM)
          modelo.position.set(base[0], base[1], base[2] - 0.62)
        }
        break
      }
      case 'fuente': {
        const base = anclaFuente()
        modelo.position.set(base[0], base[1], base[2])
        break
      }
      case 'm2': {
        const posicion = posicionTarjeta.get(anclaje.indice)
        if (posicion === undefined) {
          // Sin ranura libre: no se dibuja apilada ni reutilizando otra ranura.
          // Se saca del grupo por si ya estaba montada de un reparto anterior.
          grupo.remove(modelo)
          rechazadas.add(identificadorPieza(cargado.pieza))
          continue
        }
        modelo.position.set(posicion[0], posicion[1], posicion[2])
        break
      }
      case 'sata': {
        const posicion = posicionBahia.get(anclaje.indice)
        if (posicion === undefined) {
          // Sin sitio en la cubierta: no se dibuja superpuesta a otra unidad.
          grupo.remove(modelo)
          rechazadas.add(identificadorPieza(cargado.pieza))
          continue
        }
        modelo.position.set(posicion[0], posicion[1], posicion[2])
        break
      }
    }
    grupo.add(modelo)
    admitidas.add(identificadorPieza(cargado.pieza))
  }

  for (const cargado of cargados) {
    if (admitidas.has(identificadorPieza(cargado.pieza))) {
      marcarResaltado(cargado.modelo, cargado.pieza.resaltado === true)
    }
  }

  return {
    bahias: {
      total: bahiasCargadas.length,
      colocadas: bahiasCargadas.length - reparto.sinColocar,
      sinColocar: reparto.sinColocar,
    },
    tarjetas: {
      total: tarjetasCargadas.length,
      colocadas: tarjetasCargadas.length - repartoPlaca.sinColocar,
      sinColocar: repartoPlaca.sinColocar,
    },
    admitidas,
    rechazadas,
  }
}

/**
 * Añade o retira el contorno rojo de una pieza con error de compatibilidad.
 *
 * El contorno se construye en coordenadas locales del modelo, así sigue su
 * escala y su pose. Se elimina antes de medir para no acumular ni medir el
 * propio aviso. No decide compatibilidad: solo dibuja lo que el informe marcó.
 */
export function marcarResaltado(modelo: THREE.Object3D, resaltado: boolean): void {
  const NOMBRE = 'resaltado_incompatible'
  const anterior = modelo.getObjectByName(NOMBRE)
  if (anterior !== undefined) {
    modelo.remove(anterior)
    liberarResaltado(anterior)
  }
  if (!resaltado) return

  const caja = cajaLocal(modelo)
  const tamano = caja.getSize(new THREE.Vector3())
  const centro = caja.getCenter(new THREE.Vector3())
  if (
    !Number.isFinite(tamano.x) ||
    !Number.isFinite(tamano.y) ||
    !Number.isFinite(tamano.z) ||
    tamano.x <= 0 ||
    tamano.y <= 0 ||
    tamano.z <= 0
  ) {
    return
  }
  const geometria = new THREE.BoxGeometry(tamano.x * 1.015, tamano.y * 1.015, tamano.z * 1.015)
  const bordes = new THREE.EdgesGeometry(geometria)
  geometria.dispose()
  const material = new THREE.LineBasicMaterial({
    color: 0xff453a,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  })
  const lineas = new THREE.LineSegments(bordes, material)
  lineas.name = NOMBRE
  lineas.position.copy(centro)
  lineas.renderOrder = 10
  modelo.add(lineas)
}

/** Libera la geometría y el material del contorno. */
export function liberarResaltado(objeto: THREE.Object3D): void {
  const malla = objeto as THREE.LineSegments
  malla.geometry?.dispose()
  const material = malla.material
  if (Array.isArray(material)) {
    for (const uno of material) uno.dispose()
  } else {
    material?.dispose()
  }
}

/** Coloca el CPU en su anclaje o en el respaldo del gabinete. */
function colocarCpu(
  modelo: THREE.Object3D,
  placa: THREE.Object3D | undefined,
  grupo: THREE.Group,
): void {
  if (!colocarEnAnclaje(modelo, placa, 'anchor_cpu', grupo)) {
    const base = ANCLAJES_POR_DEFECTO.cpu
    modelo.position.set(base[0], base[1], base[2])
  }
}

/**
 * Apoya el cooler en la tapa del CPU.
 *
 * El modelo de cooler tiene su origen sobre la tapa del CPU. La separación se
 * calcula con la caja real de ambos: la altura del CPU menos lo que su propio
 * modelo sobresale por debajo del origen. Comparten anclaje a propósito; lo que
 * se evita es que el cooler se hunda en el CPU.
 */
function colocarCooler(
  modelo: THREE.Object3D,
  placa: THREE.Object3D | undefined,
  grupo: THREE.Group,
  alturaCpu: number | null,
): void {
  const desplazamiento =
    alturaCpu === null
      ? ALTURA_CPU_POR_DEFECTO
      : alturaCpu - cajaLocal(modelo).min.z
  if (!colocarEnAnclaje(modelo, placa, 'anchor_cpu', grupo, [0, 0, desplazamiento])) {
    const base = ANCLAJES_POR_DEFECTO.cpu
    modelo.position.set(base[0], base[1], base[2] + desplazamiento)
  }
}

/**
 * Huella y techo de la cubierta de la fuente en el espacio del grupo.
 *
 * El paquete no expone un anclaje para las bahías, pero sí nombra el techo de
 * la cubierta. Se lee su caja real y, si falta, se usa la huella del modelo.
 */
function leerEspacioBahias(
  gabinete: THREE.Object3D | undefined,
  grupo: THREE.Group,
): EspacioBahias {
  const techo = gabinete?.getObjectByName(TECHO_BAHIA)
  if (gabinete === undefined || techo === undefined) {
    return { ...HUELLA_BAHIA_POR_DEFECTO, superficieY: SUPERFICIE_BAHIA }
  }
  const caja = cajaEnEspacio(techo, grupo)
  return {
    minX: caja.min.x,
    maxX: caja.max.x,
    minZ: caja.min.z,
    maxZ: caja.max.z,
    superficieY: caja.max.y,
  }
}

/**
 * Reparte las unidades SATA en filas sobre la huella de la cubierta.
 *
 * Cada unidad usa su caja real en el espacio local: un disco de 3.5" con sus
 * rieles es más ancho que uno de 2.5" y no puede compartir la separación fija
 * de las bahías de 2.5". Cada fila avanza de delante hacia atrás y las filas
 * van de un lateral al otro. Si una unidad no entra en la huella, queda fuera
 * del reparto; nunca se superpone con otra.
 */
export function repartirBahiAS(
  modelos: readonly THREE.Object3D[],
  espacio: EspacioBahias,
): RepartoBahiAS {
  const entradas = modelos.map((modelo, indice) => {
    const caja = cajaLocal(modelo)
    return {
      indice,
      ancho: caja.max.x - caja.min.x,
      fondo: caja.max.z - caja.min.z,
      maxX: caja.max.x,
      minY: caja.min.y,
      minZ: caja.min.z,
    }
  })
  // Primero las unidades más profundas: así las filas de 3.5" se forman antes
  // y no desplazan a las de 2.5" a una fila nueva sin necesidad.
  entradas.sort(
    (a, b) => b.fondo - a.fondo || b.ancho - a.ancho || a.indice - b.indice,
  )

  const posiciones: (Punto | null)[] = modelos.map(() => null)
  let sinColocar = 0
  const minX = espacio.minX + MARGEN_BAHIAS
  const maxX = espacio.maxX - MARGEN_BAHIAS
  const minZ = espacio.minZ + MARGEN_BAHIAS
  const maxZ = espacio.maxZ - MARGEN_BAHIAS
  let cursorX = maxX
  let cursorZ = minZ
  let fondoFila = 0

  for (const entrada of entradas) {
    const { ancho, fondo } = entrada
    if (ancho > maxX - minX || fondo > maxZ - minZ) {
      sinColocar += 1
      continue
    }
    if (cursorX - ancho < minX - 1e-9) {
      cursorX = maxX
      cursorZ += fondoFila + SEPARACION_BAHIAS
      fondoFila = 0
    }
    if (cursorZ + fondo > maxZ + 1e-9) {
      sinColocar += 1
      continue
    }
    posiciones[entrada.indice] = [
      cursorX - entrada.maxX,
      espacio.superficieY - entrada.minY,
      cursorZ - entrada.minZ,
    ]
    cursorX -= ancho + SEPARACION_BAHIAS
    fondoFila = Math.max(fondoFila, fondo)
  }

  return { posiciones, sinColocar }
}

/** Huella de la placa donde se apoyan las tarjetas, en su espacio local. */
function leerAreaPlaca(placa: THREE.Object3D | undefined): AreaPlaca {
  if (placa === undefined) {
    return AREA_PLACA_POR_DEFECTO
  }
  const caja = cajaLocal(placa)
  return {
    minX: caja.min.x,
    maxX: caja.max.x,
    minY: caja.min.y,
    maxY: caja.max.y,
  }
}

/** Huella de una tarjeta en el plano de la placa. */
interface CajaPlaca {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/**
 * Reparte las tarjetas de placa (M.2 y mSATA) en las ranuras declaradas.
 *
 * Cada tarjeta usa la caja real de su modelo, así una M.2 2280 y una mSATA
 * con adaptador no comparten huella por suponerlas iguales. Las tarjetas de
 * mayor superficie se reparten primero. Una tarjeta solo se coloca si su
 * huella entra en la placa y no queda demasiado cerca de otra ya colocada; si
 * no, se descarta. Nunca se reutiliza una ranura ni se apila una tarjeta
 * sobre otra.
 */
export function repartirTarjetas(
  modelos: readonly THREE.Object3D[],
  area: AreaPlaca,
): RepartoPlaca {
  const entradas = modelos.map((modelo, indice) => {
    const caja = cajaLocal(modelo)
    return { indice, caja, huella: (caja.max.x - caja.min.x) * (caja.max.y - caja.min.y) }
  })
  entradas.sort((a, b) => b.huella - a.huella || a.indice - b.indice)

  const posiciones: (Punto | null)[] = modelos.map(() => null)
  const ocupadas: CajaPlaca[] = []
  let sinColocar = 0
  const minX = area.minX + MARGEN_TARJETAS
  const maxX = area.maxX - MARGEN_TARJETAS
  const minY = area.minY + MARGEN_TARJETAS
  const maxY = area.maxY - MARGEN_TARJETAS

  for (const entrada of entradas) {
    const { caja } = entrada
    let colocada = false
    for (const [ranuraX, ranuraY] of RANURAS_M2) {
      const huella: CajaPlaca = {
        minX: ranuraX + caja.min.x,
        maxX: ranuraX + caja.max.x,
        minY: ranuraY + caja.min.y,
        maxY: ranuraY + caja.max.y,
      }
      const fuera =
        huella.minX < minX - 1e-9 ||
        huella.maxX > maxX + 1e-9 ||
        huella.minY < minY - 1e-9 ||
        huella.maxY > maxY + 1e-9
      if (fuera || ocupadas.some((otra) => demasiadoCerca(huella, otra))) {
        continue
      }
      posiciones[entrada.indice] = [
        ranuraX,
        ranuraY,
        SUPERFICIE_PLACA - caja.min.z,
      ]
      ocupadas.push(huella)
      colocada = true
      break
    }
    if (!colocada) {
      sinColocar += 1
    }
  }

  return { posiciones, sinColocar }
}

/** `true` si dos huellas se tocan o quedan más cerca que la separación mínima. */
function demasiadoCerca(a: CajaPlaca, b: CajaPlaca): boolean {
  const huecoX = Math.max(b.minX - a.maxX, a.minX - b.maxX)
  const huecoY = Math.max(b.minY - a.maxY, a.minY - b.maxY)
  return huecoX < SEPARACION_TARJETAS && huecoY < SEPARACION_TARJETAS
}

/**
 * Caja de `objeto` en el espacio de `espacio`.
 *
 * Recorre la jerarquía y transforma los vértices de cada geometría al espacio
 * pedido. `Box3.setFromObject` alinea la caja al mundo y la inversa de
 * `espacio` la gira después: con un giro de 45° esa caja inflada hacía que la
 * GPU sobresaliera 120 mm cuando la API pedía 20 mm. Medir los vértices
 * directamente evita el inflado y respeta jerarquías y transformaciones.
 */
function cajaEnEspacio(objeto: THREE.Object3D, espacio: THREE.Object3D): THREE.Box3 {
  espacio.updateWorldMatrix(true, true)
  objeto.updateWorldMatrix(true, true)
  const inversa = new THREE.Matrix4().copy(espacio.matrixWorld).invert()
  return cajaDeGeometrias(objeto, inversa)
}

/**
 * Caja del modelo en el espacio de su padre, con solo su propia pose.
 *
 * A diferencia de `cajaEnEspacio`, no depende de que el objeto ya cuelgue del
 * grupo: su posición, giro y escala se expresan en el espacio del padre, que es
 * donde el montaje lo va a colocar. Sirve para medir antes de añadirlo.
 */
function cajaEnPosePropia(objeto: THREE.Object3D): THREE.Box3 {
  const pose = new THREE.Matrix4().compose(
    objeto.position,
    objeto.quaternion,
    objeto.scale,
  )
  return cajaLocal(objeto).applyMatrix4(pose)
}

/**
 * Caja del modelo en su propio espacio, sin su posición ni la de sus padres.
 *
 * Sirve para medir una pieza recién cargada aunque ya esté colocada en el
 * grupo: la inversa de su matriz elimina traslación, giro y escala externos.
 */
function cajaLocal(objeto: THREE.Object3D): THREE.Box3 {
  objeto.updateWorldMatrix(true, true)
  const inversa = new THREE.Matrix4().copy(objeto.matrixWorld).invert()
  return cajaDeGeometrias(objeto, inversa)
}

/**
 * Caja de los vértices de `objeto` en el espacio definido por `inversa`.
 *
 * Cada geometría se transforma con su matriz relativa a ese espacio, así una
 * jerarquía con grupos girados o escalados se mide vértice a vértice y no como
 * una caja alineada al mundo que luego se rota e infla el resultado.
 */
function cajaDeGeometrias(objeto: THREE.Object3D, inversa: THREE.Matrix4): THREE.Box3 {
  const caja = new THREE.Box3()
  const punto = new THREE.Vector3()
  const relativa = new THREE.Matrix4()
  objeto.traverse((hijo) => {
    const geometria = (hijo as THREE.Mesh).geometry
    const posicion = geometria?.getAttribute('position')
    if (posicion === undefined) {
      return
    }
    relativa.copy(inversa).multiply(hijo.matrixWorld)
    for (let indice = 0; indice < posicion.count; indice += 1) {
      punto.fromBufferAttribute(posicion, indice).applyMatrix4(relativa)
      caja.expandByPoint(punto)
    }
  })
  return caja
}
