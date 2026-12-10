/**
 * Recorrido de foco dentro de un modal (spec ui-review).
 *
 * Mantiene el foco entre los controles del diálogo: al llegar al último
 * vuelve al primero, y al retroceder desde el primero va al último. Si el foco
 * estaba fuera del diálogo, entra por el extremo que corresponde.
 */
export function siguienteIndiceFoco(
  indiceActual: number,
  total: number,
  retrocede: boolean,
): number {
  if (total <= 0) {
    return -1
  }
  if (indiceActual < 0 || indiceActual >= total) {
    return retrocede ? total - 1 : 0
  }
  return retrocede
    ? (indiceActual - 1 + total) % total
    : (indiceActual + 1) % total
}
