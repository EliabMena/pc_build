/**
 * Cables de alimentación del montaje (spec 4.4).
 *
 * Los cables se trazan desde los conectores reales de la GPU, la fuente, la
 * placa y cada unidad SATA ya montados, no desde medidas fijas. El montaje
 * animado los oculta mientras hay piezas en movimiento y los reconstruye al
 * terminar, así que este módulo solo construye el grupo con la configuración
 * actual.
 *
 * Solo se importa desde el cliente: depende de `three` y del paquete de
 * modelos.
 */
import * as THREE from 'three'
import type { ModeloCargado } from './carga'
import { buildGpuCables, buildSataCables } from './modelos/cables.js'

/** Pieza de una categoría, si está montada. */
function buscar(
  cargados: readonly ModeloCargado[],
  categoria: ModeloCargado['pieza']['categoria'],
): ModeloCargado | undefined {
  return cargados.find((cargado) => cargado.pieza.categoria === categoria)
}

/** Unidad SATA montada sobre la cubierta de la fuente. */
function esSata(cargado: ModeloCargado): boolean {
  return cargado.pieza.anclaje.tipo === 'sata'
}

/**
 * Construye el grupo de cables de la configuración actual.
 *
 * Devuelve `null` si no hay ninguna pieza que cablear. Cada grupo se arma solo
 * cuando están sus dos extremos: GPU-fuente para la alimentación de la GPU y
 * unidad-fuente-placa para los SATA. Una unidad sin conectores declarados no
 * inventa un cable.
 */
export function construirCablesMontaje(
  cargados: readonly ModeloCargado[],
): THREE.Object3D | null {
  const raiz = new THREE.Group()
  raiz.name = 'cables_montaje'
  const placa = buscar(cargados, 'motherboard')
  const fuente = buscar(cargados, 'psu')
  const gpu = buscar(cargados, 'gpu')

  if (gpu !== undefined && fuente !== undefined) {
    // El perfil sale de los conectores que el modelo expone: 16 pines en las
    // NVIDIA y dos de 8 pines en las AMD o en la genérica.
    const perfil = gpu.modelo.getObjectByName('power_16pin') !== undefined ? 'NVIDIA' : 'AMD'
    const cables = buildGpuCables(gpu.modelo, fuente.modelo, perfil)
    if (cables.children.length > 0) {
      raiz.add(cables)
    }
  }

  if (fuente !== undefined && placa !== undefined) {
    for (const cargado of cargados.filter(esSata)) {
      if (cargado.modelo.userData.ports === undefined) {
        continue
      }
      const cables = buildSataCables(cargado.modelo, fuente.modelo, placa.modelo)
      if (cables.children.length > 0) {
        raiz.add(cables)
      }
    }
  }

  return raiz.children.length > 0 ? raiz : null
}
