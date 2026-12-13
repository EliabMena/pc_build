import type { components } from '../api/schema'
import type { PiezaConfiguracion } from '../visor/configuracion'

const suavizar = (valor: number) => {
  const t = Math.max(0, Math.min(1, valor))
  return t * t * (3 - 2 * t)
}

/** Tiempo visible en segundos; nunca calcula datos de hardware. */
export function progresoMontajeInicio(segundos: number, animar: boolean): number {
  if (!animar) return 1
  const fase = Math.max(0, segundos) % 12
  if (fase < 2) return 1
  if (fase < 5) return 1 - suavizar((fase - 2) / 3)
  if (fase < 7) return 0
  return suavizar((fase - 7) / 5)
}

/** El cambio sucede a escala cero; una pieza única gira sin desaparecer. */
export function estadoDetalleInicio(segundos: number, cantidad: number, animar: boolean) {
  if (cantidad === 0) return { indice: null, giro: 0, escala: 1 }
  if (!animar) return { indice: 0, giro: 0, escala: 1 }
  const tiempo = Math.max(0, segundos)
  const fase = tiempo % 8
  return {
    indice: Math.floor(tiempo / 8) % cantidad,
    giro: fase / 8 * Math.PI * 2,
    escala: cantidad === 1 ? 1 : suavizar(Math.min(fase, 8 - fase) / 0.4),
  }
}

/** Conserva la representación que publica la API, incluidos los datos ausentes. */
export function piezasInicio(piezas: readonly components['schemas']['ConfigurationComponent'][]): PiezaConfiguracion[] {
  return piezas.map(({ component, category, quantity, modules }) => ({
    id: component.id, category, quantity, modules,
    model_key: component.model_key, nombre: component.name,
  }))
}
