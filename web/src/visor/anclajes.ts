/**
 * Lectura de anclajes del paquete de modelos (spec 4.3).
 *
 * El paquete crea los anclajes como hijos del modelo (placa o gabinete) y su
 * `position` está en el espacio local de ese modelo, no en el del gabinete. Si
 * el modelo lleva traslación, giro o escala, leer solo `position` deja la pieza
 * en otro espacio. Estas funciones resuelven la matriz completa del anclaje y la
 * convierten al espacio del grupo de montaje.
 *
 * Solo se importan desde el visor de cliente (`visor-3d.tsx`); nunca en SSR.
 */
import * as THREE from 'three'

/** Pose de un anclaje ya expresada en el espacio del grupo de montaje. */
export interface PoseAnclaje {
  posicion: THREE.Vector3
  quaternion: THREE.Quaternion
  escala: THREE.Vector3
}

/**
 * Matriz de un anclaje en el espacio de `espacio`.
 *
 * Recorre la jerarquía completa: `getWorldPosition` solo daría el punto en
 * coordenadas de escena, así que se compone la matriz del anclaje con la
 * inversa de `espacio`. Devuelve `null` si el ancla no existe.
 */
export function matrizAnclaje(
  anfitrion: THREE.Object3D | undefined,
  nombre: string,
  espacio: THREE.Object3D,
): THREE.Matrix4 | null {
  if (anfitrion === undefined) {
    return null
  }
  const ancla = anfitrion.getObjectByName(nombre)
  if (ancla === undefined) {
    return null
  }
  // `updateWorldMatrix` sube por los padres y actualiza sus matrices; el nieto
  // queda resuelto aunque el modelo tenga grupos intermedios transformados.
  ancla.updateWorldMatrix(true, false)
  espacio.updateWorldMatrix(true, false)
  return new THREE.Matrix4()
    .copy(espacio.matrixWorld)
    .invert()
    .multiply(ancla.matrixWorld)
}

/** Pose del anclaje en el espacio de `espacio`, o `null` si no existe. */
export function poseAnclaje(
  anfitrion: THREE.Object3D | undefined,
  nombre: string,
  espacio: THREE.Object3D,
): PoseAnclaje | null {
  const matriz = matrizAnclaje(anfitrion, nombre, espacio)
  if (matriz === null) {
    return null
  }
  const pose: PoseAnclaje = {
    posicion: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    escala: new THREE.Vector3(),
  }
  matriz.decompose(pose.posicion, pose.quaternion, pose.escala)
  return pose
}

/**
 * Coloca `modelo` en un anclaje del anfitrión.
 *
 * El desplazamiento se expresa en el espacio del anclaje (por ejemplo, la
 * separación de la ranura de RAM) y por eso se escala y se gira con él: así la
 * pieza sigue a la placa aunque esta esté trasladada, girada o escalada.
 * `orientacion` es el giro propio del modelo dentro de esa pose (la RAM usa su
 * base de ranura). Devuelve `false` si el anclaje no existe; el llamador decide
 * el respaldo.
 */
export function colocarEnAnclaje(
  modelo: THREE.Object3D,
  anfitrion: THREE.Object3D | undefined,
  nombre: string,
  espacio: THREE.Object3D,
  desplazamiento: readonly [number, number, number] = [0, 0, 0],
  orientacion?: THREE.Quaternion,
): boolean {
  const pose = poseAnclaje(anfitrion, nombre, espacio)
  if (pose === null) {
    return false
  }
  const local = new THREE.Vector3(
    desplazamiento[0] * pose.escala.x,
    desplazamiento[1] * pose.escala.y,
    desplazamiento[2] * pose.escala.z,
  ).applyQuaternion(pose.quaternion)
  modelo.position.copy(pose.posicion).add(local)
  modelo.quaternion.copy(pose.quaternion)
  if (orientacion !== undefined) {
    modelo.quaternion.multiply(orientacion)
  }
  return true
}

/**
 * Punto declarado en `userData` de un modelo, convertido al espacio de
 * `espacio`. El anclaje de la fuente vive en coordenadas locales del gabinete;
 * esta conversión evita que un gabinete transformado lo deje en otro espacio.
 */
export function puntoDeModeloEnEspacio(
  modelo: THREE.Object3D | undefined,
  punto: readonly [number, number, number],
  espacio: THREE.Object3D,
): THREE.Vector3 | null {
  if (modelo === undefined) {
    return null
  }
  modelo.updateWorldMatrix(true, false)
  espacio.updateWorldMatrix(true, false)
  return new THREE.Vector3(punto[0], punto[1], punto[2])
    .applyMatrix4(modelo.matrixWorld)
    .applyMatrix4(new THREE.Matrix4().copy(espacio.matrixWorld).invert())
}
