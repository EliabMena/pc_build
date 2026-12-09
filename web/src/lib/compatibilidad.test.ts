import { describe, expect, test } from 'bun:test'
import type { components } from '../api/schema'
import {
  agruparPorSeveridad,
  claseResaltado,
  configuracionConCandidato,
  esCompatibleCandidato,
  etiquetaEstado,
  etiquetaSeveridad,
  firmaConfiguracion,
  iconoSeveridad,
  lineasConfiguracion,
  severidadPorPieza,
  veredictoCandidato,
  type CompatibilityReport,
} from './compatibilidad'

type Category = components['schemas']['Category']
type Severity = components['schemas']['Severity']

function pieza(id: number, category: Category, name = `Pieza ${id}`) {
  return { component_id: id, category, name }
}

function resultado(
  rule: number,
  severity: Severity,
  componentes: { id: number; category: Category }[],
  missing_data: string[] = [],
): components['schemas']['CompatibilityResult'] {
  return {
    code: `regla_${rule}`,
    rule,
    severity,
    components: componentes.map(({ id, category }) => pieza(id, category)),
    message: `Explicación de la regla ${rule}.`,
    missing_data,
  }
}

function informe(
  status: CompatibilityReport['status'],
  results: components['schemas']['CompatibilityResult'][],
): CompatibilityReport {
  return {
    status,
    results,
    measurements: {},
    consumption: {
      estimated: false,
      missing: [],
      notes: [],
      parts: [],
      safety_margin_percent: 20,
      status: 'incompleto',
      suggested_margin_percent: 50,
      uncertainty_margin_percent: 10,
    },
  }
}

describe('etiquetas de compatibilidad', () => {
  test('traduce cada gravedad al español', () => {
    expect(etiquetaSeveridad('error')).toBe('Error')
    expect(etiquetaSeveridad('advertencia')).toBe('Advertencia')
    expect(etiquetaSeveridad('no_verificable')).toBe('No verificable')
    expect(etiquetaSeveridad('informacion')).toBe('Información')
  })

  test('traduce el estado global', () => {
    expect(etiquetaEstado('compatible')).toBe('Compatible')
    expect(etiquetaEstado('compatible_con_advertencias')).toBe('Compatible con advertencias')
    expect(etiquetaEstado('incompatible')).toBe('Incompatible')
    expect(etiquetaEstado('incompleta')).toBe('Incompleta')
  })
})

describe('agrupación por gravedad', () => {
  test('ordena de error a información y descarta grupos vacíos', () => {
    const grupos = agruparPorSeveridad([
      resultado(9, 'informacion', [{ id: 1, category: 'cpu' }]),
      resultado(3, 'advertencia', [{ id: 2, category: 'psu' }]),
      resultado(1, 'error', [{ id: 3, category: 'motherboard' }]),
      resultado(5, 'no_verificable', [{ id: 4, category: 'case' }], ['largo_gpu_mm']),
      resultado(2, 'error', [{ id: 5, category: 'cpu' }]),
    ])

    expect(grupos.map((grupo) => grupo.severity)).toEqual([
      'error',
      'advertencia',
      'no_verificable',
      'informacion',
    ])
    expect(grupos[0]?.etiqueta).toBe('Error')
    expect(grupos[0]?.resultados.map((item) => item.rule)).toEqual([1, 2])
    expect(grupos[2]?.resultados[0]?.missing_data).toEqual(['largo_gpu_mm'])
  })

  test('sin resultados no hay grupos', () => {
    expect(agruparPorSeveridad([])).toEqual([])
  })
})

describe('piezas afectadas', () => {
  test('conserva la peor gravedad de cada pieza e ignora información', () => {
    const mapa = severidadPorPieza([
      resultado(1, 'informacion', [
        { id: 1, category: 'cpu' },
        { id: 2, category: 'motherboard' },
      ]),
      resultado(2, 'no_verificable', [{ id: 1, category: 'cpu' }], ['socket']),
      resultado(3, 'error', [{ id: 2, category: 'motherboard' }]),
    ])

    expect(mapa.get(1)).toBe('no_verificable')
    expect(mapa.get(2)).toBe('error')
    expect(mapa.size).toBe(2)
  })

  test('clase de resaltado según gravedad y sin clase para información', () => {
    expect(claseResaltado('error')).toContain('ring-error')
    expect(claseResaltado('advertencia')).toContain('ring-warning')
    expect(claseResaltado('no_verificable')).toContain('ring-unverified')
    expect(claseResaltado('informacion')).toBe('')
  })
})

describe('configuración enviada a la API', () => {
  test('convierte las piezas elegidas en líneas del contrato', () => {
    expect(
      lineasConfiguracion([
        { id: 7, category: 'cpu', quantity: 1 },
        { id: 40, category: 'storage', quantity: 2 },
      ]),
    ).toEqual([
      { component_id: 7, category: 'cpu', quantity: 1 },
      { component_id: 40, category: 'storage', quantity: 2 },
    ])
  })

  test('un candidato de la misma categoría reemplaza la pieza elegida', () => {
    const lineas = configuracionConCandidato(
      [
        { id: 7, category: 'cpu', quantity: 1 },
        { id: 40, category: 'storage', quantity: 2 },
      ],
      { id: 9, category: 'cpu' },
    )

    expect(lineas).toEqual([
      { component_id: 40, category: 'storage', quantity: 2 },
      { component_id: 9, category: 'cpu', quantity: 1 },
    ])
  })

  test('un candidato de almacenamiento se suma a las unidades', () => {
    const mismaUnidad = configuracionConCandidato(
      [{ id: 40, category: 'storage', quantity: 2 }],
      { id: 40, category: 'storage' },
    )
    expect(mismaUnidad).toEqual([{ component_id: 40, category: 'storage', quantity: 3 }])

    const nuevaUnidad = configuracionConCandidato(
      [{ id: 40, category: 'storage', quantity: 2 }],
      { id: 41, category: 'storage' },
    )
    expect(nuevaUnidad).toEqual([
      { component_id: 40, category: 'storage', quantity: 2 },
      { component_id: 41, category: 'storage', quantity: 1 },
    ])
  })

  test('la firma de la configuración no depende del orden', () => {
    const a = firmaConfiguracion([
      { id: 7, category: 'cpu', quantity: 1 },
      { id: 40, category: 'storage', quantity: 2 },
    ])
    const b = firmaConfiguracion([
      { id: 40, category: 'storage', quantity: 2 },
      { id: 7, category: 'cpu', quantity: 1 },
    ])

    expect(a).toBe(b)
    expect(a).not.toBe(firmaConfiguracion([{ id: 7, category: 'cpu', quantity: 2 }]))
  })
})

describe('veredicto de una pieza candidata', () => {
  test('un error que involucra la pieza la vuelve incompatible', () => {
    const reporte = informe('incompatible', [
      resultado(1, 'error', [{ id: 9, category: 'cpu' }]),
    ])
    expect(veredictoCandidato(reporte, 9)).toBe('incompatible')
    expect(esCompatibleCandidato(reporte, 9)).toBe(false)
  })

  test('una advertencia sigue siendo compatible', () => {
    const reporte = informe('compatible_con_advertencias', [
      resultado(8, 'advertencia', [{ id: 9, category: 'psu' }]),
    ])
    expect(veredictoCandidato(reporte, 9)).toBe('advertencia')
    expect(esCompatibleCandidato(reporte, 9)).toBe(true)
  })

  test('no verificable nunca cuenta como compatible', () => {
    const reporte = informe('incompleta', [
      resultado(5, 'no_verificable', [{ id: 9, category: 'gpu' }], ['largo_gpu_mm']),
    ])
    expect(veredictoCandidato(reporte, 9)).toBe('no_verificable')
    expect(esCompatibleCandidato(reporte, 9)).toBe(false)
  })

  test('solo información significa compatible', () => {
    const reporte = informe('compatible', [
      resultado(1, 'informacion', [{ id: 9, category: 'cpu' }]),
    ])
    expect(veredictoCandidato(reporte, 9)).toBe('compatible')
    expect(esCompatibleCandidato(reporte, 9)).toBe(true)
  })

  test('un error de otra pieza no descarta al candidato', () => {
    const reporte = informe('incompatible', [
      resultado(1, 'error', [{ id: 2, category: 'motherboard' }]),
      resultado(2, 'informacion', [{ id: 9, category: 'cpu' }]),
    ])
    expect(veredictoCandidato(reporte, 9)).toBe('compatible')
    expect(esCompatibleCandidato(reporte, 9)).toBe(true)
  })

  test('sin resultados sobre la pieza no se afirma compatibilidad', () => {
    const reporte = informe('incompatible', [
      resultado(1, 'error', [{ id: 2, category: 'motherboard' }]),
    ])
    expect(veredictoCandidato(reporte, 9)).toBe('sin_datos')
    expect(esCompatibleCandidato(reporte, 9)).toBe(false)
  })
})

describe('iconoSeveridad', () => {
  test('cada gravedad tiene su ícono semántico del sistema de diseño', () => {
    expect(iconoSeveridad('error')).toBe('error')
    expect(iconoSeveridad('advertencia')).toBe('warning')
    expect(iconoSeveridad('no_verificable')).toBe('help')
    expect(iconoSeveridad('informacion')).toBe('info')
  })
})
