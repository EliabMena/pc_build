/**
 * Filtro de impactos para la selección con puntero del visor (spec 4.6).
 *
 * Solo cuentan las mallas opacas y visibles. `Raycaster` no descarta por sí
 * solo los objetos ocultos, así que la vista de pieza sola necesita esta
 * comprobación: el teclado recorre todas las piezas, pero el puntero no puede
 * tocar las que no se dibujan.
 */
import type * as THREE from 'three'

/**
 * `true` si el objeto y todos sus ancestros se dibujan.
 */
export function esVisible(objeto: THREE.Object3D): boolean {
  let actual: THREE.Object3D | null = objeto
  while (actual !== null) {
    if (!actual.visible) return false
    actual = actual.parent
  }
  return true
}

/**
 * `true` si el impacto sirve para seleccionar una pieza.
 *
 * Se descartan las piezas ocultas, las líneas (contornos y cables) y las mallas
 * transparentes como el vidrio del gabinete: así tocar una pieza a través del
 * vidrio no selecciona el gabinete. Las piezas se siguen viendo; solo cambia
 * qué recibe el toque.
 */
export function esImpactoSeleccionable(objeto: THREE.Object3D): boolean {
  if (!esVisible(objeto)) return false
  const malla = objeto as THREE.Mesh
  if (malla.isMesh !== true) return false
  const materiales = Array.isArray(malla.material) ? malla.material : [malla.material]
  return materiales.every((material) => material.transparent !== true)
}
