import { describe, expect, test } from 'bun:test'
import {
  claseArmador,
  claseColumnaEspacios,
  claseLateralArmador,
  claseListaEspacios,
  claseResumenArmador,
  claseVisorArmador,
  resumenSeSuperpone,
} from './armador-layout'

const CLASES_DEL_ARMADOR = [
  claseArmador,
  claseColumnaEspacios,
  claseListaEspacios,
  claseVisorArmador,
  claseLateralArmador,
  claseResumenArmador,
]

describe('disposición del armador', () => {
  test('en escritorio reparte espacios, visor y lateral en 30/45/25 con tokens', () => {
    expect(claseArmador).toContain('lg:flex')
    expect(claseColumnaEspacios).toContain('lg:flex-6')
    expect(claseVisorArmador).toContain('lg:flex-9')
    expect(claseLateralArmador).toContain('lg:flex-5')
    expect(claseArmador).not.toContain('grid-cols')
    expect(claseArmador).not.toContain('hidden')
  })

  test('solo usa tokens: sin valores arbitrarios entre corchetes', () => {
    for (const clase of CLASES_DEL_ARMADOR) {
      expect(clase).not.toContain('[')
      expect(clase).not.toContain(']')
    }
  })

  test('estira las columnas a ancho completo en móvil y alinea arriba en escritorio', () => {
    expect(claseArmador).toContain('items-stretch')
    expect(claseArmador).toContain('lg:items-start')
  })

  test('los espacios y el almacenamiento forman una lista vertical compacta', () => {
    expect(claseColumnaEspacios).toContain('flex-col')
    expect(claseListaEspacios).toContain('flex-col')
    expect(claseListaEspacios).not.toContain('grid-cols')
  })

  test('el lateral se fija en escritorio y su contenido extenso sigue accesible', () => {
    expect(claseLateralArmador).toContain('flex-col')
    expect(claseLateralArmador).toContain('lg:sticky')
    expect(claseLateralArmador).toContain('lg:top-section')
    expect(claseLateralArmador).toContain('lg:max-h-screen')
    expect(claseLateralArmador).toContain('lg:overflow-y-auto')
    expect(claseLateralArmador).toContain('lg:pb-section')
    expect(claseLateralArmador).not.toContain('fixed')
    expect(resumenSeSuperpone(claseLateralArmador)).toBe(false)
    expect(resumenSeSuperpone(claseResumenArmador)).toBe(false)
    expect(claseResumenArmador).not.toContain('bottom-0')
    expect(claseResumenArmador).not.toContain('z-10')
    expect(claseResumenArmador).not.toContain('backdrop-blur')
  })

  test('detecta las clases que volverían a tapar el visor', () => {
    expect(resumenSeSuperpone('fixed inset-x-0 bottom-0 z-10')).toBe(true)
    expect(resumenSeSuperpone('-mx-gutter-md bg-surface/95')).toBe(true)
    expect(resumenSeSuperpone('lg:col-span-5 flex-col')).toBe(false)
  })

  test('la ruta del armador usa las tres columnas sin superposición', async () => {
    const fuente = await Bun.file(new URL('../routes/armador.tsx', import.meta.url)).text()

    expect(fuente).toContain('claseArmador')
    expect(fuente).toContain('claseLateralArmador')
    expect(fuente).toContain('claseListaEspacios')
    expect(fuente).not.toContain('sticky bottom-0')
  })
})
