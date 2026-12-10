import { describe, expect, test } from 'bun:test'
import {
  claseArmadorAncho,
  claseColumnaControles,
  claseColumnaEspacios,
  claseColumnaVisor,
  claseRejillaArmador,
  claseResumenArmador,
  resumenSeSuperpone,
} from './armador-layout'

describe('disposición del armador', () => {
  test('el resumen no se fija al borde inferior de la ventana', () => {
    expect(resumenSeSuperpone(claseResumenArmador)).toBe(false)
    expect(claseResumenArmador).not.toContain('bottom-0')
    expect(claseResumenArmador).not.toContain('z-10')
    expect(claseResumenArmador).not.toContain('backdrop-blur')
  })

  test('el resumen queda bajo la tabla con una regla de 2px', () => {
    expect(claseResumenArmador).toContain('border-t-2')
    expect(claseResumenArmador).not.toContain('sticky')
  })

  test('la rejilla usa tres columnas con raíles de 340px y 220px', () => {
    const fuente = Bun.file(new URL('../styles.css', import.meta.url))
    return fuente.text().then((css) => {
      expect(css).toContain('--spacing-rail-espacios: 340px')
      expect(css).toContain('--spacing-rail-controles: 220px')
      expect(css).toContain("grid-template-areas: 'espacios visor controles'")
      expect(css).toContain('minmax(0, 1fr)')
    })
  })

  test('expone las áreas de cada columna sin ocultar el visor', () => {
    expect(claseArmadorAncho).toBe('armador-ancho')
    expect(claseRejillaArmador).toBe('armador-grilla')
    expect(claseColumnaEspacios).toBe('armador-espacios')
    expect(claseColumnaVisor).toBe('armador-visor')
    expect(claseColumnaControles).toBe('armador-controles')
    for (const clase of [claseRejillaArmador, claseColumnaVisor]) {
      expect(clase).not.toContain('hidden')
      expect(clase).not.toContain('flex')
    }
  })

  test('detecta las clases que volverían a tapar el visor', () => {
    expect(resumenSeSuperpone('fixed inset-x-0 bottom-0 z-10')).toBe(true)
    expect(resumenSeSuperpone('-mx-gutter-md bg-surface/95')).toBe(true)
    expect(resumenSeSuperpone('xl:sticky xl:top-20')).toBe(false)
  })

  test('la ruta del armador usa la rejilla de tres columnas y ya no oculta el visor', async () => {
    const fuente = await Bun.file(new URL('../routes/armador.tsx', import.meta.url)).text()

    expect(fuente).toContain('claseRejillaArmador')
    expect(fuente).toContain('claseResumenArmador')
    expect(fuente).toContain('claseColumnaEspacios')
    expect(fuente).not.toContain('Ocultar vista 3D')
    expect(fuente).not.toContain('Elegir pieza')
    expect(fuente).not.toContain('text-headline-md')
  })
})
