import { describe, expect, test } from 'bun:test'
import {
  claseArmador,
  claseColumnaEspacios,
  claseLateralArmador,
  claseListaEspacios,
  claseResumenArmador,
  resumenSeSuperpone,
} from './armador-layout'

describe('disposición del armador', () => {
  test('en escritorio reparte espacios, visor y lateral en 30/45/25', () => {
    expect(claseArmador).toContain(
      'lg:grid-cols-[minmax(0,3fr)_minmax(0,4.5fr)_minmax(0,2.5fr)]',
    )
    expect(claseArmador).not.toContain('flex')
    expect(claseArmador).not.toContain('hidden')
  })

  test('los espacios y el almacenamiento forman una lista vertical compacta', () => {
    expect(claseColumnaEspacios).toContain('flex-col')
    expect(claseListaEspacios).toContain('flex-col')
    expect(claseListaEspacios).not.toContain('grid-cols')
  })

  test('el lateral se fija solo en escritorio, dentro de su propia columna', () => {
    expect(claseLateralArmador).toContain('lg:sticky')
    expect(claseLateralArmador).toContain('lg:top-section')
    expect(resumenSeSuperpone(claseLateralArmador)).toBe(false)
    expect(resumenSeSuperpone(claseResumenArmador)).toBe(false)
    expect(claseResumenArmador).not.toContain('bottom-0')
    expect(claseResumenArmador).not.toContain('z-10')
    expect(claseResumenArmador).not.toContain('backdrop-blur')
  })

  test('detecta las clases que volverían a tapar el visor', () => {
    expect(resumenSeSuperpone('fixed inset-x-0 bottom-0 z-10')).toBe(true)
    expect(resumenSeSuperpone('-mx-gutter-md bg-surface/95')).toBe(true)
    expect(resumenSeSuperpone('lg:sticky lg:top-section')).toBe(false)
  })

  test('la ruta del armador usa las tres columnas y el lateral sin superposición', async () => {
    const fuente = await Bun.file(new URL('../routes/armador.tsx', import.meta.url)).text()

    expect(fuente).toContain('claseArmador')
    expect(fuente).toContain('claseLateralArmador')
    expect(fuente).toContain('claseListaEspacios')
    expect(fuente).not.toContain('sticky bottom-0')
  })
})
