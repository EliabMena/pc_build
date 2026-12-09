/**
 * Escala por medidas reales del catálogo (spec 4.5).
 *
 * Comprueba que la placa toma el formato real, la GPU su longitud y el cooler
 * líquido su radiador, sin acumular factores al remontar ni deformar un dato
 * ausente.
 */
import { describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import {
  aplicarDimensiones,
  dimensionesFormatoPlaca,
  factorEscala,
  medidasDeEspecificaciones,
} from './dimensiones'

describe('factorEscala', () => {
  test('sin medidas válidas conserva el modelo', () => {
    expect(factorEscala(null, 240)).toBe(1)
    expect(factorEscala(360, null)).toBe(1)
    expect(factorEscala(0, 240)).toBe(1)
    expect(factorEscala(-10, 240)).toBe(1)
    expect(factorEscala(Number.NaN, 240)).toBe(1)
  })

  test('calcula la proporción entre la medida real y la del modelo', () => {
    expect(factorEscala(360, 240)).toBe(1.5)
    expect(factorEscala(170, 340)).toBe(0.5)
  })

  test('acota un dato absurdo para no deformar la escena sin límite', () => {
    expect(factorEscala(5000, 1)).toBe(3)
    expect(factorEscala(1, 5000)).toBe(0.25)
  })
})

describe('dimensionesFormatoPlaca', () => {
  test('reconoce los formatos modelados', () => {
    expect(dimensionesFormatoPlaca('ATX')).toEqual([244, 305])
    expect(dimensionesFormatoPlaca('Micro-ATX')).toEqual([244, 244])
    expect(dimensionesFormatoPlaca('mATX')).toEqual([244, 244])
    expect(dimensionesFormatoPlaca('Mini-ITX')).toEqual([170, 170])
  })

  test('un formato desconocido no inventa medidas', () => {
    expect(dimensionesFormatoPlaca(null)).toBeNull()
    expect(dimensionesFormatoPlaca('')).toBeNull()
    expect(dimensionesFormatoPlaca('Thin-ITX')).toBeNull()
  })
})

describe('medidasDeEspecificaciones', () => {
  test('toma solo el campo que corresponde a la categoría', () => {
    expect(medidasDeEspecificaciones('gpu', { length_mm: 336 })).toEqual({
      gpuLengthMm: 336,
    })
    expect(
      medidasDeEspecificaciones('motherboard', { form_factor: 'Micro-ATX' }),
    ).toEqual({ motherboardFormFactor: 'Micro-ATX' })
    expect(
      medidasDeEspecificaciones('cooler', { radiator_size_mm: 360 }),
    ).toEqual({ radiatorMm: 360 })
    expect(medidasDeEspecificaciones('case', { max_gpu_length_mm: 360 })).toEqual(
      {},
    )
  })

  test('un dato inválido queda como ausente', () => {
    expect(medidasDeEspecificaciones('gpu', { length_mm: -1 })).toEqual({
      gpuLengthMm: null,
    })
    expect(medidasDeEspecificaciones('gpu', null)).toEqual({ gpuLengthMm: null })
  })
})

describe('aplicarDimensiones', () => {
  test('la placa escala ancho y alto al formato real, sin acumular', () => {
    const placa = new THREE.Group()
    placa.userData = { width_mm: 244, height_mm: 305 }
    aplicarDimensiones(placa, 'motherboard', {
      motherboardFormFactor: 'Mini-ITX',
    })
    expect(placa.scale.x).toBeCloseTo(170 / 244)
    expect(placa.scale.y).toBeCloseTo(170 / 305)
    expect(placa.scale.z).toBe(1)

    aplicarDimensiones(placa, 'motherboard', {
      motherboardFormFactor: 'Mini-ITX',
    })
    expect(placa.scale.x).toBeCloseTo(170 / 244)

    aplicarDimensiones(placa, 'motherboard', { motherboardFormFactor: 'ATX' })
    expect(placa.scale.x).toBeCloseTo(1)
    expect(placa.scale.y).toBeCloseTo(1)
  })

  test('la GPU escala solo su longitud', () => {
    const gpu = new THREE.Group()
    gpu.userData = { length_mm: 304 }
    aplicarDimensiones(gpu, 'gpu', { gpuLengthMm: 380 })
    expect(gpu.scale.x).toBeCloseTo(380 / 304)
    expect(gpu.scale.y).toBe(1)
    expect(gpu.scale.z).toBe(1)

    aplicarDimensiones(gpu, 'gpu', { gpuLengthMm: 304 })
    expect(gpu.scale.x).toBeCloseTo(1)
  })

  test('el radiador se alarga sin estirar los ventiladores', () => {
    const cooler = new THREE.Group()
    cooler.userData = { radiator_mm: 240 }
    const radiador = new THREE.Group()
    radiador.name = 'radiator_240'
    const nucleo = new THREE.Mesh(new THREE.BoxGeometry(23.6, 2.7, 11.8))
    nucleo.name = 'radiator_core'
    const ventilador = new THREE.Group()
    ventilador.name = 'rad_fan_0'
    ventilador.position.x = 6
    radiador.add(nucleo, ventilador)
    cooler.add(radiador)

    aplicarDimensiones(cooler, 'cooler', { radiatorMm: 360 })
    expect(nucleo.scale.x).toBeCloseTo(1.5)
    expect(ventilador.position.x).toBeCloseTo(9)
    expect(ventilador.scale.x).toBe(1)

    aplicarDimensiones(cooler, 'cooler', { radiatorMm: 240 })
    expect(nucleo.scale.x).toBeCloseTo(1)
    expect(ventilador.position.x).toBeCloseTo(6)
  })
})
