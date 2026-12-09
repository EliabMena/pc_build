/**
 * Selección con puntero del visor (spec 4.6).
 *
 * La pieza sola oculta el resto, pero `Raycaster` sigue alcanzando mallas
 * ocultas: el filtro debe rechazarlas aunque el teclado las recorra.
 */
import { expect, test } from 'bun:test'
import * as THREE from 'three'
import { esImpactoSeleccionable } from './seleccion-puntero'

function mallaEn(raiz: THREE.Object3D, visible = true): THREE.Mesh {
  const malla = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial(),
  )
  raiz.add(malla)
  raiz.visible = visible
  return malla
}

test('el puntero no selecciona una pieza oculta por la vista de pieza sola', () => {
  const raiz = new THREE.Group()
  const pieza = new THREE.Group()
  const malla = mallaEn(pieza, false)
  raiz.add(pieza)

  expect(esImpactoSeleccionable(malla)).toBe(false)

  pieza.visible = true
  expect(esImpactoSeleccionable(malla)).toBe(true)
})

test('el puntero no selecciona un ancestro oculto ni una malla transparente', () => {
  const raiz = new THREE.Group()
  const malla = mallaEn(raiz)

  expect(esImpactoSeleccionable(malla)).toBe(true)

  raiz.visible = false
  expect(esImpactoSeleccionable(malla)).toBe(false)

  raiz.visible = true
  ;(malla.material as THREE.MeshBasicMaterial).transparent = true
  expect(esImpactoSeleccionable(malla)).toBe(false)
})
