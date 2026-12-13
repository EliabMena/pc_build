import { describe, expect, test } from 'bun:test'
import {
  CORTE_TRES_COLUMNAS_REM,
  claseArmadorAncho,
  claseColumnaControles,
  claseColumnaEspacios,
  claseColumnaVisor,
  claseRejillaArmador,
  claseResumenArmador,
  resumenSeSuperpone,
  tresColumnasPara,
  visorProporcion,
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

  test('mantiene tres columnas y controles visibles en los anchos de escritorio', () => {
    expect(tresColumnasPara(1024)).toBe(true)
    expect(tresColumnasPara(1280)).toBe(true)
    expect(tresColumnasPara(1440)).toBe(true)
    expect(visorProporcion(1024)).toBeLessThan(0.6)
    expect(visorProporcion(1280)).toBeLessThan(0.6)
    expect(visorProporcion(1440)).toBeGreaterThanOrEqual(0.6)
  })

  test('la rejilla y la visibilidad de controles comparten el mismo corte', async () => {
    const css = await Bun.file(new URL('../styles.css', import.meta.url)).text()
    const visor = await Bun.file(new URL('../visor/visor.tsx', import.meta.url)).text()

    expect(css).toContain(`@media (min-width: ${CORTE_TRES_COLUMNAS_REM}rem)`)
    expect(css).not.toContain('@media (min-width: 90rem)')
    expect(css).toContain('.armador-controles-toggle')
    expect(css).toContain('.armador-controles-panel')
    expect(visor).not.toContain('lg:hidden')
    expect(visor).not.toContain('lg:block')
    expect(visor).toContain('armador-controles-toggle')
    expect(visor).toContain('armador-controles-panel')
  })

  test('móvil pliega controles y escritorio los mantiene visibles', async () => {
    const css = (await Bun.file(new URL('../styles.css', import.meta.url)).text()).replaceAll(
      '\r\n',
      '\n',
    )
    const visor = await Bun.file(new URL('../visor/visor.tsx', import.meta.url)).text()

    expect(css).toContain("grid-template-areas:\n      'visor'\n      'espacios'\n      'controles'")
    expect(css).toContain('.armador-controles-panel {\n    display: none;')
    expect(css).toContain('.armador-controles-panel[data-abierto=\'true\'] {\n    display: block;')
    expect(css).toContain('.armador-controles-panel {\n      display: block;')
    expect(css).not.toContain('reading-flow: grid-rows;')
    expect(visor).toContain('const [panelAbierto, setPanelAbierto] = useState(false)')
    expect(visor).toContain('aria-expanded={panelAbierto}')
    expect(visor).toContain("window.matchMedia(`(min-width: ${CORTE_TRES_COLUMNAS_REM}rem)`)")
    expect(visor).toContain("consulta.addEventListener('change', alCambiarAncho)")
  })

  test('expone las áreas de cada columna sin ocultar el visor', () => {
    expect(claseArmadorAncho).toBe('armador-ancho')
    expect(claseRejillaArmador).toContain('armador-grilla border border-outline')
    expect(claseColumnaEspacios).toContain('armador-espacios min-w-0')
    expect(claseColumnaEspacios).toContain('lg:border-r lg:border-outline')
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
    expect(fuente).toContain('id="armador-slot-visor-movil"')
    expect(fuente.indexOf('id="armador-slot-visor-movil"')).toBeLessThan(
      fuente.indexOf('<section className={claseColumnaEspacios}'),
    )
    expect(fuente.indexOf('<section className={claseColumnaEspacios}')).toBeLessThan(
      fuente.indexOf('id="armador-slot-controles-movil"'),
    )
    expect(fuente.indexOf('<section className={claseColumnaEspacios}')).toBeLessThan(
      fuente.indexOf('id="armador-slot-visor-escritorio"'),
    )
    expect(fuente.indexOf('id="armador-slot-visor-escritorio"')).toBeLessThan(
      fuente.indexOf('id="armador-slot-controles-escritorio"'),
    )
    expect(fuente).toContain('id="armador-slot-visor-escritorio"')
    expect(fuente).toContain('id="armador-slot-controles-escritorio"')
    expect(fuente).not.toMatch(/tabIndex=\{[1-9]/)
  })
})
