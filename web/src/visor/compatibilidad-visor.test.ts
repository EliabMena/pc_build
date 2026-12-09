/**
 * Compatibilidad aplicada al visor (spec 4.5).
 *
 * El visor no calcula reglas: estas pruebas usan un informe ya emitido por la
 * API y comprueban que solo se traducen sus resultados (error rojo y exceso de
 * GPU), sin inferir nada cuando falta el informe.
 */
import { describe, expect, test } from 'bun:test'
import type {
  CompatibilityReport,
  CompatibilityResult,
} from '../lib/compatibilidad'
import type { PiezaEnVisor } from './configuracion'
import {
  aplicarCompatibilidad,
  excesoGpuMm,
  explicacionesPieza,
  piezasConError,
  resultadosPorPieza,
  textoExcesoGpu,
} from './compatibilidad-visor'

function resultado(
  rule: number,
  severity: CompatibilityResult['severity'],
  ids: readonly number[],
  message: string,
): CompatibilityResult {
  return {
    rule,
    code: `regla_${rule}`,
    severity,
    components: ids.map((id) => ({
      category: 'gpu',
      component_id: id,
      name: `Pieza ${id}`,
    })),
    message,
    missing_data: [],
  }
}

function informe(
  results: readonly CompatibilityResult[],
  gpuClearance: number | null = null,
): CompatibilityReport {
  return {
    status: 'incompatible',
    results: [...results],
    measurements: { gpu_clearance_mm: gpuClearance, psu_margin_w: null },
    consumption: {
      status: 'completo',
      base_w: 0,
      uncertainty_margin_percent: 0,
      safety_margin_percent: 20,
      suggested_margin_percent: 50,
      minimum_w: null,
      suggested_w: null,
      estimated: false,
      parts: [],
      missing: [],
      notes: [],
    },
  }
}

const ERROR_GPU = resultado(5, 'error', [7, 3], 'La GPU no cabe en el gabinete.')
const AVISO = resultado(8, 'advertencia', [9], 'El margen de la fuente es bajo.')
const CUMPLIDA = resultado(1, 'informacion', [7], 'El socket coincide.')

function pieza(
  categoria: PiezaEnVisor['categoria'],
  componenteId?: number,
): PiezaEnVisor {
  return {
    clave: categoria === 'gpu' ? 'gpu_nvidia' : 'case_midtower',
    categoria,
    anclaje: categoria === 'gpu' ? { tipo: 'gpu' } : { tipo: 'gabinete' },
    componenteId,
  }
}

describe('resultadosPorPieza', () => {
  test('cruza cada resultado con sus piezas y omite las reglas cumplidas', () => {
    const mapa = resultadosPorPieza(informe([ERROR_GPU, AVISO, CUMPLIDA]))
    expect(mapa.get(7)).toEqual([ERROR_GPU])
    expect(mapa.get(3)).toEqual([ERROR_GPU])
    expect(mapa.get(9)).toEqual([AVISO])
    expect(mapa.get(1)).toBeUndefined()
  })

  test('sin informe no inventa resultados', () => {
    expect(resultadosPorPieza(null).size).toBe(0)
    expect(resultadosPorPieza(undefined).size).toBe(0)
  })
})

describe('piezasConError', () => {
  test('solo marca las piezas con gravedad de error', () => {
    expect(piezasConError(informe([ERROR_GPU, AVISO]))).toEqual(new Set([7, 3]))
    expect(piezasConError(null)).toEqual(new Set())
  })
})

describe('excesoGpuMm', () => {
  test('una holgura negativa es el exceso de la GPU', () => {
    expect(excesoGpuMm(informe([], -25))).toBe(25)
    expect(excesoGpuMm(informe([], 40))).toBeNull()
    expect(excesoGpuMm(informe([], 0))).toBeNull()
    expect(excesoGpuMm(informe([], null))).toBeNull()
    expect(excesoGpuMm(null)).toBeNull()
  })

  test('el texto usa la medida de la API', () => {
    expect(textoExcesoGpu(25)).toBe('La GPU sobresale 25 mm del gabinete.')
    expect(textoExcesoGpu(0)).toBeNull()
    expect(textoExcesoGpu(null)).toBeNull()
  })
})

describe('aplicarCompatibilidad', () => {
  test('resalta solo las piezas con error y asigna el exceso a la GPU', () => {
    const gpu = pieza('gpu', 7)
    const gabinete = pieza('case', 3)
    const fuente = pieza('case', 9)
    const sinId = pieza('gpu')
    const aplicadas = aplicarCompatibilidad(
      [gpu, gabinete, fuente, sinId],
      informe([ERROR_GPU, AVISO], -25),
    )
    expect(aplicadas[0]!.resaltado).toBe(true)
    expect(aplicadas[0]!.excesoGpuMm).toBe(25)
    expect(aplicadas[1]!.resaltado).toBe(true)
    expect(aplicadas[2]!.resaltado).toBe(false)
    expect(aplicadas[2]!.excesoGpuMm).toBeNull()
    expect(aplicadas[3]!.resaltado).toBe(false)
  })

  test('sin informe no resalta ni afirma nada', () => {
    const aplicadas = aplicarCompatibilidad([pieza('gpu', 7)], null)
    expect(aplicadas[0]!.resaltado).toBe(false)
    expect(aplicadas[0]!.excesoGpuMm).toBeNull()
  })
})

describe('estados sintéticos del informe (4.5)', () => {
  test('error: solo resalta y explica lo que la API marcó como error', () => {
    const aplicadas = aplicarCompatibilidad([pieza('gpu', 7)], informe([ERROR_GPU]))
    expect(aplicadas[0]!.resaltado).toBe(true)
    expect(explicacionesPieza(informe([ERROR_GPU]), 7).map((uno) => uno.severity)).toEqual([
      'error',
    ])
  })

  test('advertencia: se explica sin tratarla como error', () => {
    const aplicadas = aplicarCompatibilidad([pieza('case', 9)], informe([AVISO]))
    expect(aplicadas[0]!.resaltado).toBe(false)
    expect(explicacionesPieza(informe([AVISO]), 9).map((uno) => uno.severity)).toEqual([
      'advertencia',
    ])
  })

  test('no verificable: no se resalta, no se afirma compatible y conserva el dato faltante', () => {
    const faltante: CompatibilityResult = {
      ...resultado(5, 'no_verificable', [7], 'No se puede medir la holgura.'),
      missing_data: ['longitud máxima de la GPU'],
    }
    const reporte = informe([faltante])
    const aplicadas = aplicarCompatibilidad([pieza('gpu', 7)], reporte)

    expect(aplicadas[0]!.resaltado).toBe(false)
    const explicaciones = explicacionesPieza(reporte, 7)
    expect(explicaciones.map((uno) => uno.severity)).toEqual(['no_verificable'])
    expect(explicaciones[0]!.missing_data).toEqual(['longitud máxima de la GPU'])
  })

  test('obsoleto: un informe de otra configuración no toca las piezas actuales', () => {
    const viejo = resultado(5, 'error', [99], 'La GPU vieja no cabe.')
    const reporte = informe([viejo], -25)

    const aplicadas = aplicarCompatibilidad([pieza('gpu', 7)], reporte)
    expect(aplicadas[0]!.resaltado).toBe(false)
    expect(explicacionesPieza(reporte, 7)).toEqual([])
  })
})

describe('explicacionesPieza', () => {
  test('devuelve los mensajes de la API de más grave a menos', () => {
    const aviso = resultado(8, 'advertencia', [7], 'Aviso del validador.')
    const explicaciones = explicacionesPieza(informe([aviso, ERROR_GPU]), 7)
    expect(explicaciones.map((uno) => uno.message)).toEqual([
      'La GPU no cabe en el gabinete.',
      'Aviso del validador.',
    ])
  })

  test('sin pieza o sin informe no inventa explicaciones', () => {
    expect(explicacionesPieza(informe([ERROR_GPU]), undefined)).toEqual([])
    expect(explicacionesPieza(null, 7)).toEqual([])
  })
})
