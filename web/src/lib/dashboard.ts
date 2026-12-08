/**
 * Datos de las gráficas del dashboard (spec 3.7).
 *
 * Solo traduce los agregados que publica la API a puntos de gráfica; no
 * calcula compatibilidad, consumo ni FPS.
 */
import type { components } from '../api/schema'

export type DashboardReport = components['schemas']['DashboardReport']

/** Punto de una gráfica: etiqueta visible y valor numérico. */
export interface PuntoGrafica {
  nombre: string
  valor: number
}

/** Configuraciones guardadas por banda de presupuesto. */
export function datosPresupuesto(informe: DashboardReport): PuntoGrafica[] {
  return informe.budget_ranges.map((banda) => ({
    nombre: banda.label,
    valor: banda.configurations,
  }))
}

/** Consultas de FPS por origen del dato; el total no se repite. */
export function datosCobertura(informe: DashboardReport): PuntoGrafica[] {
  const cobertura = informe.data_coverage
  return [
    { nombre: 'Directos', valor: cobertura.direct },
    { nombre: 'Estimados', valor: cobertura.estimated },
    { nombre: 'Extrapolados', valor: cobertura.extrapolated },
    { nombre: 'Sin datos', valor: cobertura.insufficient },
  ]
}
