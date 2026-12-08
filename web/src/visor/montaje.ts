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
 */
import * as THREE from 'three'
import { colocarEnAnclaje, puntoDeModeloEnEspacio } from './anclajes'
import type { ModeloCargado } from './carga'
import { nombreAnclaRam } from './configuracion'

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

/** Posiciones de las bahías de 2.5"/3.5" sobre la cubierta de la fuente (x, z). */
export const BAHIAS_SATA: readonly (readonly [number, number])[] = [
  [21.5, 6.5],
  [13.5, 6.5],
  [21.5, 14.0],
  [13.5, 14.0],
]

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
): void {
  const gabinete = cargados.find((cargado) => cargado.pieza.anclaje.tipo === 'gabinete')
  const placa = cargados.find((cargado) => cargado.pieza.anclaje.tipo === 'placa')
  if (gabinete !== undefined) grupo.add(gabinete.modelo)
  if (placa !== undefined) grupo.add(placa.modelo)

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

  const superficieBahia = leerSuperficieBahia(gabinete?.modelo, grupo)

  // El CPU va primero: el cooler necesita la altura real de su tapa.
  let alturaCpu: number | null = null
  for (const cargado of cargados) {
    if (cargado.pieza.categoria !== 'cpu') {
      continue
    }
    colocarCpu(cargado.modelo, placa?.modelo, grupo)
    grupo.add(cargado.modelo)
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
        const [x, y] = RANURAS_M2[anclaje.indice % RANURAS_M2.length] ?? RANURAS_M2[0]!
        const alto = Math.floor(anclaje.indice / RANURAS_M2.length)
        const caja = cajaLocal(modelo)
        modelo.position.set(x, y, SUPERFICIE_PLACA - caja.min.z + alto * 0.4)
        break
      }
      case 'sata': {
        const [x, z] = BAHIAS_SATA[anclaje.indice % BAHIAS_SATA.length] ?? BAHIAS_SATA[0]!
        const alto = Math.floor(anclaje.indice / BAHIAS_SATA.length)
        const caja = cajaLocal(modelo)
        modelo.position.set(x, superficieBahia - caja.min.y + alto * 1.4, z)
        break
      }
    }
    grupo.add(modelo)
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
 * Techo de la cubierta de la fuente en el espacio del grupo.
 *
 * El paquete no expone un anclaje para las bahías, pero sí nombra el techo de
 * la cubierta. Se lee su caja real y, si falta, se usa la constante del modelo.
 */
function leerSuperficieBahia(
  gabinete: THREE.Object3D | undefined,
  grupo: THREE.Group,
): number {
  const techo = gabinete?.getObjectByName(TECHO_BAHIA)
  if (gabinete === undefined || techo === undefined) {
    return SUPERFICIE_BAHIA
  }
  gabinete.updateWorldMatrix(true, true)
  grupo.updateWorldMatrix(true, false)
  const caja = new THREE.Box3().setFromObject(techo)
  const inversa = new THREE.Matrix4().copy(grupo.matrixWorld).invert()
  return caja.applyMatrix4(inversa).max.y
}

/**
 * Caja del modelo en su propio espacio, sin su posición ni la de sus padres.
 *
 * Sirve para medir una pieza recién cargada aunque ya esté colocada en el
 * grupo: la inversa de su matriz elimina traslación, giro y escala externos.
 */
function cajaLocal(objeto: THREE.Object3D): THREE.Box3 {
  objeto.updateMatrixWorld(true)
  const inversa = new THREE.Matrix4().copy(objeto.matrixWorld).invert()
  return new THREE.Box3().setFromObject(objeto).applyMatrix4(inversa)
}
