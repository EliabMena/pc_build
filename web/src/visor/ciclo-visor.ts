/**
 * Decisión de redibujo del ciclo del visor (spec 4.6).
 *
 * Tres fuentes mueven la escena: el montaje animado, la órbita y el límite de
 * cámara. El giro automático y su amortiguación los resuelve
 * `OrbitControls.update()`, que además avisa por `change`; el visor ya escucha
 * ese aviso. La comprobación de la caja solo se consulta si las otras dos están
 * quietas, igual que en el ciclo, por eso llega como función. Sin ninguna de
 * las tres no hay nada nuevo que mostrar y el visor puede quedarse sin dibujar.
 *
 * Sin dependencias de `three` ni del DOM: se prueba sola.
 */

/** Indica si el cuadro actual necesita un dibujo nuevo. */
export function cuadroNecesitaDibujo(
  animando: boolean,
  movido: boolean,
  fuera: () => boolean,
): boolean {
  return animando || movido || fuera()
}
