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

const ETIQUETA_ERROR: Record<string, string> = {
  cpu_socket: 'Procesador y placa no comparten zócalo',
  memory_type: 'Memoria y placa usan tipos distintos',
  memory_modules: 'Cantidad de módulos de memoria incompatible',
  memory_capacity: 'Memoria fuera del máximo de la placa',
  case_form_factor: 'La placa no cabe en el gabinete',
  gpu_length: 'La tarjeta gráfica no cabe en el gabinete',
  cooler_clearance: 'El cooler no cabe en el gabinete',
  cooler_socket: 'El cooler no es compatible con el zócalo',
  psu_power: 'La fuente no alcanza la potencia necesaria',
  psu_connectors: 'La fuente no trae los conectores necesarios',
  storage_slots: 'No hay espacio para más unidades de almacenamiento',
  m2_slots: 'No hay ranuras M.2 suficientes',
  sata_ports: 'No hay puertos SATA suficientes',
  integrated_graphics: 'El procesador no tiene gráficos integrados para la salida de video',
}

/**
 * Etiqueta comprensible de un error de compatibilidad.
 *
 * El código estable se reserva para logs; la pantalla explica la regla en
 * español. Un código desconocido no se muestra crudo.
 */
export function etiquetaErrorCompatibilidad(codigo: string): string {
  return ETIQUETA_ERROR[codigo] ?? 'Error de compatibilidad sin clasificar'
}
