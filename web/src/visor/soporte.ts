/**
 * Detección de soporte 3D en el navegador (spec 4.1).
 *
 * No confirma capacidades gráficas avanzadas: solo que exista un contexto
 * WebGL. Sin él el visor muestra «Visor 3D no disponible» y el resto sigue igual.
 */
export function puedeMostrar3d(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false
  }
  try {
    const lienzo = document.createElement('canvas')
    return lienzo.getContext('webgl2') !== null || lienzo.getContext('webgl') !== null
  } catch {
    return false
  }
}
