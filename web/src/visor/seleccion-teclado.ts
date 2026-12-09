/**
 * Selección de piezas del visor con el teclado (spec 4.5).
 *
 * Módulo puro, sin `three` ni DOM: traduce una tecla a un movimiento dentro de
 * la lista de piezas colocadas. El visor solo informa qué `componenteId` quedó
 * seleccionado; la explicación la arma la capa de compatibilidad con el informe
 * de la API.
 */

/** Movimiento de la selección que produce una tecla. */
export type AccionSeleccion =
  | 'siguiente'
  | 'anterior'
  | 'primera'
  | 'ultima'
  | 'limpiar'

/**
 * Acción de una tecla, o `null` si no corresponde a la selección.
 *
 * Las flechas recorren las piezas; Inicio y Fin saltan a los extremos; Escape
 * quita la selección. Cualquier otra tecla, incluido Tab, se deja pasar para no
 * atrapar el foco.
 */
export function accionTeclado(tecla: string): AccionSeleccion | null {
  switch (tecla) {
    case 'ArrowRight':
    case 'ArrowDown':
      return 'siguiente'
    case 'ArrowLeft':
    case 'ArrowUp':
      return 'anterior'
    case 'Home':
      return 'primera'
    case 'End':
      return 'ultima'
    case 'Escape':
      return 'limpiar'
    default:
      return null
  }
}

/**
 * Componente que queda seleccionado al aplicar una acción.
 *
 * Recorre la lista en ciclo. Si la selección actual ya no está en la lista
 * (porque la pieza se retiró), la siguiente empieza por el primer elemento y la
 * anterior por el último. Sin piezas devuelve `null`.
 */
export function siguienteComponente(
  componentes: readonly number[],
  actual: number | null,
  accion: AccionSeleccion,
): number | null {
  if (accion === 'limpiar') {
    return null
  }
  if (componentes.length === 0) {
    return null
  }
  if (accion === 'primera') {
    return componentes[0] ?? null
  }
  if (accion === 'ultima') {
    return componentes[componentes.length - 1] ?? null
  }
  const indice = actual === null ? -1 : componentes.indexOf(actual)
  if (indice === -1) {
    return accion === 'siguiente'
      ? (componentes[0] ?? null)
      : (componentes[componentes.length - 1] ?? null)
  }
  const paso = accion === 'siguiente' ? 1 : -1
  return componentes[(indice + paso + componentes.length) % componentes.length] ?? null
}
