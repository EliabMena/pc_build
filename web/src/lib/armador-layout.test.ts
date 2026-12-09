import { describe, expect, test } from 'bun:test'
import {
  claseDisposicionArmador,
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

  test('solo se fija dentro de su propia columna en pantallas anchas', () => {
    expect(claseResumenArmador).toContain('xl:sticky')
  })

  test('la lista y el visor van lado a lado desde escritorio y apilados en móvil', () => {
    expect(claseDisposicionArmador).toContain('lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')
    expect(claseDisposicionArmador).not.toContain('flex')
    expect(claseDisposicionArmador).not.toContain('hidden')
  })

  test('detecta las clases que volverían a tapar el visor', () => {
    expect(resumenSeSuperpone('fixed inset-x-0 bottom-0 z-10')).toBe(true)
    expect(resumenSeSuperpone('-mx-gutter-md bg-surface/95')).toBe(true)
    expect(resumenSeSuperpone('xl:sticky xl:top-20')).toBe(false)
  })

  test('la ruta del armador usa la disposición sin superposición', async () => {
    const fuente = await Bun.file(new URL('../routes/armador.tsx', import.meta.url)).text()

    expect(fuente).toContain('claseDisposicionArmador')
    expect(fuente).toContain('claseResumenArmador')
    expect(fuente).not.toContain('sticky bottom-0')
  })
})
