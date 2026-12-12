import type { components } from '../api/schema'
import type { PiezaConfiguracion } from '../visor/configuracion'

/** Progreso visual: nunca calcula datos de hardware. */
export function progresoMontajeInicio(top: number, height: number, animar: boolean): number {
  if (!animar || height <= 0) return 1
  return Math.max(0, Math.min(1, -top / height))
}

/** Conserva la representación que publica la API, incluidos los datos ausentes. */
export function piezasInicio(piezas: readonly components['schemas']['ConfigurationComponent'][]): PiezaConfiguracion[] {
  return piezas.map(({ component, category, quantity, modules }) => ({
    id: component.id, category, quantity, modules,
    model_key: component.model_key, nombre: component.name,
  }))
}
