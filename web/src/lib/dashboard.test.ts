import { expect, test } from 'bun:test'
import type { components } from '../api/schema'
import {
  datosCobertura,
  datosPresupuesto,
  etiquetaErrorCompatibilidad,
} from './dashboard'

type DashboardReport = components['schemas']['DashboardReport']

function informe(parcial: Partial<DashboardReport> = {}): DashboardReport {
  return {
    budget_ranges: [
      { label: 'Menos de 500 USD', min_price: 0, max_price: 500, configurations: 2 },
      { label: '3000 USD o más', min_price: 3000, max_price: null, configurations: 5 },
    ],
    compatibility_errors: [],
    data_coverage: {
      direct: 4,
      estimated: 3,
      extrapolated: 2,
      insufficient: 1,
      total: 10,
    },
    most_queried_games: [],
    most_selected_components: [],
    notes: [],
    ...parcial,
  }
}

test('las gráficas usan las etiquetas y los valores del dashboard', () => {
  expect(datosPresupuesto(informe())).toEqual([
    { nombre: 'Menos de 500 USD', valor: 2 },
    { nombre: '3000 USD o más', valor: 5 },
  ])
})

test('la cobertura separa cada origen y no repite el total', () => {
  expect(datosCobertura(informe())).toEqual([
    { nombre: 'Directos', valor: 4 },
    { nombre: 'Estimados', valor: 3 },
    { nombre: 'Extrapolados', valor: 2 },
    { nombre: 'Sin datos', valor: 1 },
  ])
})

test('los errores de compatibilidad usan etiquetas comprensibles', () => {
  expect(etiquetaErrorCompatibilidad('gpu_length')).toBe(
    'La tarjeta gráfica no cabe en el gabinete',
  )
  expect(etiquetaErrorCompatibilidad('cpu_socket')).toContain('zócalo')
})

test('un código desconocido no se muestra crudo', () => {
  const etiqueta = etiquetaErrorCompatibilidad('codigo_interno')

  expect(etiqueta).toBe('Error de compatibilidad sin clasificar')
  expect(etiqueta).not.toContain('codigo_interno')
})
