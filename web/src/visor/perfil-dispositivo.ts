/**
 * Perfil de calidad del equipo para cualquier visor 3D (specs 4.2 y 4.7).
 *
 * Centraliza la lectura del navegador para que el visor del armador y el
 * modelo individual del catálogo elijan el mismo perfil. Sin navegador usa el
 * perfil prudente: el módulo no toca el DOM. Solo se importa desde componentes
 * de cliente.
 */
import { elegirCalidad, leerPerfil, type AjustesCalidad } from './calidad-visor'

/** Ajustes que el visor aplica según el equipo; sin navegador, perfil prudente. */
export function ajustesDelDispositivo(): AjustesCalidad {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return elegirCalidad({
      movil: false,
      nucleos: null,
      memoriaGb: null,
      movimientoReducido: false,
      pixelRatio: 1,
    })
  }
  const navegador = navigator as Navigator & { deviceMemory?: number }
  const movimientoReducido =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return elegirCalidad(
    leerPerfil({
      userAgent: navegador.userAgent,
      maxTouchPoints: navegador.maxTouchPoints,
      hardwareConcurrency: navegador.hardwareConcurrency ?? null,
      deviceMemory: navegador.deviceMemory ?? null,
      movimientoReducido,
      pixelRatio: window.devicePixelRatio,
    }),
  )
}
