import { describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import {
  colocarEnAnclaje,
  matrizAnclaje,
  poseAnclaje,
  puntoDeModeloEnEspacio,
} from './anclajes'

/** Comprueba dos puntos con tolerancia de coma flotante. */
function esperarPunto(actual: THREE.Vector3, esperado: THREE.Vector3): void {
  expect(actual.x).toBeCloseTo(esperado.x, 6)
  expect(actual.y).toBeCloseTo(esperado.y, 6)
  expect(actual.z).toBeCloseTo(esperado.z, 6)
}

/** Comprueba dos giros comparando su ángulo, que no depende del signo. */
function esperarGiro(actual: THREE.Quaternion, esperado: THREE.Quaternion): void {
  expect(actual.angleTo(esperado)).toBeLessThan(1e-6)
}

/** Placa sintética con un anclaje, para probar transformaciones completas. */
function placaConAncla(
  nombre: string,
  posicion: readonly [number, number, number],
): { placa: THREE.Group; ancla: THREE.Object3D } {
  const placa = new THREE.Group()
  const ancla = new THREE.Object3D()
  ancla.name = nombre
  ancla.position.set(posicion[0], posicion[1], posicion[2])
  placa.add(ancla)
  return { placa, ancla }
}

describe('anclajes del paquete (4.3)', () => {
  test('sin transformación, el anclaje coincide con su posición local', () => {
    const grupo = new THREE.Group()
    const { placa } = placaConAncla('anchor_ram_1', [5.5, 8.5, 0.985])
    grupo.add(placa)
    grupo.updateMatrixWorld(true)

    const pose = poseAnclaje(placa, 'anchor_ram_1', grupo)

    expect(pose).not.toBeNull()
    esperarPunto(pose!.posicion, new THREE.Vector3(5.5, 8.5, 0.985))
  })

  test('un ancla bajo un padre con traslación, giro y escala se resuelve en el grupo', () => {
    const grupo = new THREE.Group()
    const { placa, ancla } = placaConAncla('anchor_ram_1', [5.5, 8.5, 0.985])
    const subgrupo = new THREE.Group()
    subgrupo.position.set(1, -2, 0.5)
    subgrupo.rotation.set(0.1, 0.9, -0.2)
    subgrupo.scale.set(0.9, 1.1, 0.7)
    subgrupo.add(ancla)
    placa.add(subgrupo)
    placa.position.set(12, -3, 7)
    placa.rotation.set(0.35, -0.6, 0.25)
    placa.scale.set(1.25, 0.8, 1.6)
    grupo.add(placa)
    grupo.updateMatrixWorld(true)

    // Coordenada mundial esperada: matriz completa del ancla dentro del grupo.
    const esperado = new THREE.Vector3()
    ancla.getWorldPosition(esperado)
    const pose = poseAnclaje(placa, 'anchor_ram_1', grupo)

    expect(pose).not.toBeNull()
    esperarPunto(pose!.posicion, esperado)
    // La lectura local antigua (`ancla.position`) quedaría en otro espacio.
    expect(pose!.posicion.distanceTo(ancla.position)).toBeGreaterThan(1)
  })

  test('con el grupo transformado, la pose queda en el espacio local del grupo', () => {
    const grupo = new THREE.Group()
    grupo.position.set(0, 10, -4)
    grupo.rotation.set(0, Math.PI / 3, 0)
    const { placa } = placaConAncla('anchor_cpu', [2, 3, 4])
    grupo.add(placa)
    grupo.updateMatrixWorld(true)

    const esperado = new THREE.Vector3(2, 3, 4)
      .applyMatrix4(placa.matrixWorld)
      .applyMatrix4(new THREE.Matrix4().copy(grupo.matrixWorld).invert())
    const pose = poseAnclaje(placa, 'anchor_cpu', grupo)

    expect(pose).not.toBeNull()
    esperarPunto(pose!.posicion, esperado)
  })

  test('colocarEnAnclaje sigue el giro y la escala de la placa', () => {
    const grupo = new THREE.Group()
    const { placa, ancla } = placaConAncla('anchor_ram_1', [2, 3, 4])
    placa.position.set(12, -3, 7)
    placa.rotation.set(0.35, -0.6, 0.25)
    placa.scale.set(1.25, 0.8, 1.6)
    grupo.add(placa)
    const pieza = new THREE.Object3D()
    grupo.add(pieza)
    grupo.updateMatrixWorld(true)

    const base = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(1, 0, 0),
      ),
    )
    const colocado = colocarEnAnclaje(
      pieza,
      placa,
      'anchor_ram_1',
      grupo,
      [0, 0, -0.62],
      base,
    )

    expect(colocado).toBe(true)
    placa.updateMatrixWorld(true)
    pieza.updateWorldMatrix(true, false)

    // La pieza queda en el punto del anclaje desplazado en su propio espacio.
    const esperado = ancla.position.clone().add(new THREE.Vector3(0, 0, -0.62))
    esperado.applyMatrix4(placa.matrixWorld)
    esperarPunto(pieza.getWorldPosition(new THREE.Vector3()), esperado)

    const giroPlaca = placa.getWorldQuaternion(new THREE.Quaternion())
    const giroEsperado = giroPlaca.clone().multiply(base)
    esperarGiro(pieza.getWorldQuaternion(new THREE.Quaternion()), giroEsperado)

    // El montaje anterior (posición local + desplazamiento) caía fuera del ancla.
    const anterior = ancla.position.clone().add(new THREE.Vector3(0, 0, -0.62))
    expect(pieza.position.distanceTo(anterior)).toBeGreaterThan(1)
  })

  test('un ancla ausente no inventa pose ni mueve la pieza', () => {
    const grupo = new THREE.Group()
    const { placa } = placaConAncla('anchor_ram_0', [0, 0, 0])
    grupo.add(placa)
    const pieza = new THREE.Object3D()
    pieza.position.set(9, 9, 9)

    expect(poseAnclaje(placa, 'anchor_ram_3', grupo)).toBeNull()
    expect(matrizAnclaje(placa, 'anchor_ram_3', grupo)).toBeNull()
    expect(colocarEnAnclaje(pieza, placa, 'anchor_ram_3', grupo)).toBe(false)
    expect(pieza.position.toArray()).toEqual([9, 9, 9])
  })

  test('el anclaje de la fuente en userData se convierte al espacio del grupo', () => {
    const grupo = new THREE.Group()
    grupo.position.set(-3, 2, 8)
    grupo.rotation.set(0.2, -0.5, 0.1)
    const gabinete = new THREE.Group()
    gabinete.position.set(6, -1, 2)
    gabinete.rotation.set(0.1, 0.8, -0.3)
    gabinete.scale.set(1.2, 0.9, 1.4)
    grupo.add(gabinete)
    grupo.updateMatrixWorld(true)

    const local: readonly [number, number, number] = [-4.75, -19.8, 7.9]
    const punto = puntoDeModeloEnEspacio(gabinete, local, grupo)
    const esperado = new THREE.Vector3(local[0], local[1], local[2])
      .applyMatrix4(gabinete.matrixWorld)
      .applyMatrix4(new THREE.Matrix4().copy(grupo.matrixWorld).invert())

    expect(punto).not.toBeNull()
    esperarPunto(punto!, esperado)
    expect(punto!.distanceTo(new THREE.Vector3(local[0], local[1], local[2]))).toBeGreaterThan(1)
  })
})
