/**
 * Pruebas Playwright del armador con modal y visor 3D (ui-review).
 *
 * Requieren una API con el dataset cargado y una web arrancada con `API_URL`
 * apuntando a esa API. Solo leen catálogo, vista previa y compatibilidad: no
 * guardan configuraciones ni escriben en la base de datos.
 */
import { expect, test, type Locator, type Page } from 'playwright/test'

const CLAVE_CONFIGURACION = 'pc-builder:mi-configuracion'
const VISOR_3D = 'Vista 3D de la configuración'

async function preparar(page: Page) {
  await page.addInitScript(() => window.localStorage.clear())
  await page.goto('/armador')
  await expect(page.getByRole('heading', { name: 'Arma tu configuración' })).toBeVisible()
}

function tarjetaCategoria(page: Page, nombre: string): Locator {
  return page.locator('section[aria-labelledby="espacios"] li').filter({ hasText: nombre })
}

async function abrirSelectorCategoria(page: Page, nombre: string): Promise<Locator> {
  await tarjetaCategoria(page, nombre)
    .getByRole('button', { name: 'Elegir', exact: true })
    .click()
  const dialogo = page.getByRole('dialog')
  await expect(dialogo).toBeVisible()
  return dialogo
}

async function elegirEnDialogo(
  dialogo: Locator,
  consulta: string,
  nombrePieza: string,
  accion: 'Elegir' | 'Cambiar' = 'Elegir',
) {
  await dialogo.getByLabel(/^Buscar /).fill(consulta)
  const fila = dialogo.locator('li[data-pieza-id]').filter({ hasText: nombrePieza })
  await expect(fila).toBeVisible()
  await fila.getByRole('button', { name: accion, exact: true }).click()
  await expect(dialogo).toBeHidden()
}

async function abrirUnidad(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Agregar unidad' }).click()
  const dialogo = page.getByRole('dialog')
  await expect(dialogo).toBeVisible()
  return dialogo
}

async function comprobarModalMovil(page: Page, dialogo: Locator) {
  const caja = await dialogo.boundingBox()
  const ventana = page.viewportSize()
  expect(caja).not.toBeNull()
  expect(ventana).not.toBeNull()
  expect(caja!.y).toBeGreaterThanOrEqual(0)
  expect(caja!.y + caja!.height).toBeLessThanOrEqual(ventana!.height + 1)
  expect(caja!.height).toBeLessThanOrEqual(ventana!.height)
  await expect(dialogo.getByLabel(/^Buscar /)).toBeInViewport()
  await expect(
    dialogo.getByRole('button', { name: 'Cerrar el selector' }),
  ).toBeInViewport()
  await expect(dialogo.locator('li[data-pieza-id]')).toHaveCount(8)

  const desplazamiento = await dialogo.evaluate((panel) => {
    const contenedor = Array.from(panel.querySelectorAll<HTMLElement>('div')).find(
      (elemento) => {
        const estilo = getComputedStyle(elemento)
        return estilo.overflowY === 'auto' && elemento.scrollHeight > elemento.clientHeight
      },
    )
    if (contenedor === undefined) {
      return null
    }
    contenedor.scrollTop = contenedor.scrollHeight
    return {
      scrollTop: contenedor.scrollTop,
      scrollHeight: contenedor.scrollHeight,
      clientHeight: contenedor.clientHeight,
    }
  })
  expect(desplazamiento).not.toBeNull()
  expect(desplazamiento!.scrollTop).toBeGreaterThan(0)
}

async function comprobarTarjetaEspecificaciones(
  page: Page,
  dialogo: Locator,
  nombrePieza: string,
  chips: readonly string[],
) {
  const fila = dialogo.locator('li[data-pieza-id]').filter({ hasText: nombrePieza }).first()
  await expect(fila).toBeVisible()

  const lista = fila.getByRole('list', { name: 'Especificaciones clave' })
  await expect(lista).toBeVisible()
  await expect(lista.getByRole('listitem')).toHaveCount(chips.length)
  for (const chip of chips) {
    await expect(fila.getByText(chip, { exact: true })).toBeVisible()
  }

  const nombre = fila.getByText(nombrePieza, { exact: true })
  const precio = fila.getByText('Precio N/D', { exact: true })
  await expect(precio).toBeVisible()
  await expect(fila).not.toContainText('$0')

  const cajaNombre = await nombre.boundingBox()
  const cajaPrecio = await precio.boundingBox()
  const cajaChips = await lista.boundingBox()
  expect(cajaNombre).not.toBeNull()
  expect(cajaPrecio).not.toBeNull()
  expect(cajaChips).not.toBeNull()
  expect(cajaPrecio!.x).toBeGreaterThan(cajaNombre!.x + 40)
  expect(cajaChips!.y).toBeGreaterThan(cajaNombre!.y + cajaNombre!.height - 1)

  const boton = fila.getByRole('button', { name: 'Elegir', exact: true })
  const cajaBoton = await boton.boundingBox()
  expect(cajaBoton).not.toBeNull()
  expect(cajaBoton!.height).toBeGreaterThanOrEqual(44)
  expect(cajaBoton!.width).toBeGreaterThanOrEqual(44)

  await expect(page.getByRole('dialog')).toBeVisible()
}

async function comprobarSubtituloUnaLinea(dialogo: Locator) {
  const subtitulo = dialogo.getByText('Datos y precios vienen del dataset.', {
    exact: true,
  })
  await expect(subtitulo).toBeVisible()

  const medidas = await subtitulo.evaluate((elemento) => {
    const estilo = getComputedStyle(elemento)
    return {
      whiteSpace: estilo.whiteSpace,
      rects: elemento.getClientRects().length,
      scrollHeight: elemento.scrollHeight,
      clientHeight: elemento.clientHeight,
      scrollWidth: elemento.scrollWidth,
      clientWidth: elemento.clientWidth,
    }
  })

  expect(medidas.whiteSpace).toBe('nowrap')
  expect(medidas.rects).toBe(1)
  expect(medidas.scrollHeight).toBeLessThanOrEqual(medidas.clientHeight + 1)
  expect(medidas.scrollWidth).toBeLessThanOrEqual(medidas.clientWidth + 1)
}

async function leerConfiguracion(page: Page) {
  return page.evaluate(
    (clave) => JSON.parse(window.localStorage.getItem(clave) ?? '[]'),
    CLAVE_CONFIGURACION,
  )
}

async function esperarFotograma(canvas: Locator) {
  await expect(canvas).toBeVisible()
  await canvas.evaluate(
    (lienzo) =>
      new Promise<void>((resolver) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolver())),
      ),
  )
}

async function comprobarDetalle3d(page: Page): Promise<Locator> {
  const visor = page.getByRole('application', { name: VISOR_3D })
  await visor.focus()
  await page.keyboard.press('Home')
  const detalle = page.locator('section[aria-live="polite"]')
  await expect(detalle).toBeVisible()
  await expect(detalle).not.toContainText('Toca una pieza del visor')
  await expect(detalle.locator('h3')).not.toBeEmpty()
  return detalle
}

test('escritorio: lista y visor lado a lado, modal de elegir/cambiar/quitar y 3D', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'solo escritorio')
  await preparar(page)

  const lista = await page.locator('section[aria-labelledby="espacios"]').boundingBox()
  const visor = await page.locator('section[aria-labelledby="visor"]').boundingBox()
  expect(lista).not.toBeNull()
  expect(visor).not.toBeNull()
  expect(visor!.x).toBeGreaterThan(lista!.x + 100)
  expect(Math.abs(visor!.y - lista!.y)).toBeLessThan(80)
  expect(await page.getByRole('tablist').count()).toBe(0)
  await expect(page.getByRole('button', { name: 'Ocultar vista 3D' })).toBeVisible()

  const dialogoCpu = await abrirSelectorCategoria(page, 'Procesador')
  await expect(dialogoCpu).toHaveAttribute('aria-modal', 'true')
  await expect(dialogoCpu.getByLabel(/^Buscar /)).toBeFocused()
  await comprobarTarjetaEspecificaciones(page, dialogoCpu, 'AMD 1000', [
    'Socket AM4',
    'TDP 65 W',
    'Gráficos Radeon',
  ])
  await comprobarSubtituloUnaLinea(dialogoCpu)
  // Captura posterior a la carga: tarjetas con chips y badge visibles.
  await page.screenshot({ path: testInfo.outputPath('armador-modal-specs-escritorio.png') })
  await page.screenshot({ path: testInfo.outputPath('armador-modal.png') })
  await elegirEnDialogo(dialogoCpu, 'AMD 2650', 'AMD 2650')

  const tarjetaCpu = tarjetaCategoria(page, 'Procesador')
  await expect(tarjetaCpu).toContainText('AMD 2650')
  const cambiarCpu = tarjetaCpu.locator('[data-foco-pieza]')
  await expect(cambiarCpu).toBeFocused()
  const guardadoCpu = await leerConfiguracion(page)
  expect(guardadoCpu[0]?.model_key).toMatch(/^cpu_/)
  await expect(
    page
      .locator('section[aria-labelledby="compatibilidad"]')
      .getByText('Incompleta', { exact: true }),
  ).toBeVisible()

  await cambiarCpu.click()
  const dialogoCambio = page.getByRole('dialog')
  await expect(dialogoCambio).toContainText('Cambiar procesador')
  await page.keyboard.press('Shift+Tab')
  expect(
    await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
  ).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialogoCambio).toBeHidden()
  await expect(cambiarCpu).toBeFocused()

  await cambiarCpu.click()
  const dialogoCambioPrecio = page.getByRole('dialog')
  await expect(dialogoCambioPrecio).toBeVisible()
  await dialogoCambioPrecio.getByLabel(/^Buscar /).fill('AMD 3850')
  const fila3850 = dialogoCambioPrecio.locator('li[data-pieza-id]').filter({ hasText: 'AMD 3850' })
  await expect(fila3850.getByText('$149.90', { exact: true })).toBeVisible()
  await expect(fila3850.getByText('Socket AM5', { exact: true })).toBeVisible()
  await expect(fila3850.getByText('TDP 105 W', { exact: true })).toBeVisible()
  await elegirEnDialogo(dialogoCambioPrecio, 'AMD 3850', 'AMD 3850', 'Cambiar')
  await expect(tarjetaCpu).toContainText('AMD 3850')
  await expect(cambiarCpu).toBeFocused()

  await elegirEnDialogo(await abrirUnidad(page), 'R7SSD-120G', 'AMD RADEON-R7SSD-120G')
  await page.getByLabel('Cantidad de AMD RADEON-R7SSD-120G').fill('2')
  await elegirEnDialogo(await abrirUnidad(page), 'R7SSD-240G', 'AMD RADEON-R7SSD-240G')

  const unidades = page.locator('section[aria-labelledby="almacenamiento"] li')
  await expect(unidades).toHaveCount(2)
  await unidades
    .filter({ hasText: '120G' })
    .getByRole('button', { name: 'Cambiar', exact: true })
    .click()
  await elegirEnDialogo(
    page.getByRole('dialog'),
    'R7SSD-480G',
    'AMD RADEON-R7SSD-480G',
    'Cambiar',
  )

  const seccionAlmacenamiento = page.locator('section[aria-labelledby="almacenamiento"]')
  await expect(seccionAlmacenamiento).toContainText('480G')
  await expect(seccionAlmacenamiento).toContainText('240G')
  await expect(seccionAlmacenamiento).not.toContainText('120G')
  await expect(page.getByLabel('Cantidad de AMD RADEON-R7SSD-480G')).toHaveValue('2')
  const guardadoUnidades = (await leerConfiguracion(page)).filter(
    (pieza: { category: string }) => pieza.category === 'storage',
  )
  expect(guardadoUnidades.map((pieza: { quantity: number }) => pieza.quantity)).toEqual([2, 1])
  for (const unidad of guardadoUnidades) {
    expect(unidad.model_key).toMatch(/^ssd_/)
  }

  await unidades.filter({ hasText: '240G' }).getByRole('button', { name: 'Quitar' }).click()
  await expect(unidades).toHaveCount(1)
  await expect(seccionAlmacenamiento).not.toContainText('240G')
  await expect(
    page
      .locator('section[aria-labelledby="compatibilidad"]')
      .getByText('Incompleta', { exact: true }),
  ).toBeVisible()

  const lienzo = page.locator('#visor-3d canvas').first()
  await esperarFotograma(lienzo)
  const detalle3d = await comprobarDetalle3d(page)
  await detalle3d.screenshot({ path: testInfo.outputPath('armador-detalle-3d.png') })

  await page.screenshot({ path: testInfo.outputPath('armador-escritorio.png'), fullPage: true })
})

test('móvil: lista y visor apilados sin pestañas, modal cabe y 3D presente', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'solo móvil')
  await preparar(page)

  const dialogo = await abrirSelectorCategoria(page, 'Procesador')
  await comprobarTarjetaEspecificaciones(page, dialogo, 'AMD 1000', [
    'Socket AM4',
    'TDP 65 W',
    'Gráficos Radeon',
  ])
  await comprobarSubtituloUnaLinea(dialogo)
  // Captura superior, después de la carga: chips, badge y subtítulo visibles.
  await page.screenshot({ path: testInfo.outputPath('armador-modal-specs-movil.png') })
  await comprobarModalMovil(page, dialogo)
  await page.screenshot({ path: testInfo.outputPath('armador-movil-modal-scroll.png') })
  await expect(dialogo.getByLabel(/^Buscar /)).toBeFocused()
  await dialogo.getByRole('button', { name: 'Cerrar el selector' }).click()
  await expect(dialogo).toBeHidden()
  const disparador = tarjetaCategoria(page, 'Procesador').getByRole('button', {
    name: 'Elegir',
    exact: true,
  })
  await expect(disparador).toBeFocused()

  const dialogoReabierto = await abrirSelectorCategoria(page, 'Procesador')
  await comprobarModalMovil(page, dialogoReabierto)
  await page.screenshot({ path: testInfo.outputPath('armador-movil-modal.png') })
  await elegirEnDialogo(dialogoReabierto, 'AMD 2650', 'AMD 2650')

  expect(await page.getByRole('tablist').count()).toBe(0)
  const lista = await page.locator('section[aria-labelledby="espacios"]').boundingBox()
  const almacenamiento = await page
    .locator('section[aria-labelledby="almacenamiento"]')
    .boundingBox()
  const visor = await page.locator('section[aria-labelledby="visor"]').boundingBox()
  expect(lista).not.toBeNull()
  expect(almacenamiento).not.toBeNull()
  expect(visor).not.toBeNull()
  expect(visor!.y).toBeGreaterThan(almacenamiento!.y)
  await expect(page.locator('section[aria-labelledby="visor"]')).toBeVisible()

  await elegirEnDialogo(
    await abrirSelectorCategoria(page, 'Tarjeta gráfica'),
    'RTX 3060 V2 OC',
    'Asus Dual GeForce RTX 3060 V2 OC Edition',
  )
  await elegirEnDialogo(await abrirUnidad(page), 'R7SSD-120G', 'AMD RADEON-R7SSD-120G')

  const lienzo = page.locator('#visor-3d canvas').first()
  await lienzo.scrollIntoViewIfNeeded()
  await esperarFotograma(lienzo)
  const detalle3d = await comprobarDetalle3d(page)
  await detalle3d.screenshot({ path: testInfo.outputPath('armador-movil-detalle-3d.png') })

  await page.screenshot({ path: testInfo.outputPath('armador-movil-visor.png') })
  await page.screenshot({ path: testInfo.outputPath('armador-movil.png'), fullPage: true })
})

test('sin WebGL: aviso de visor no disponible y resto del armador intacto', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'solo escritorio')
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      tipo: string,
      ...argumentos: unknown[]
    ) {
      if (tipo === 'webgl' || tipo === 'webgl2' || tipo === 'experimental-webgl') {
        return null
      }
      return original.apply(this, [tipo, ...argumentos] as never)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await preparar(page)
  await elegirEnDialogo(
    await abrirSelectorCategoria(page, 'Procesador'),
    'AMD 2650',
    'AMD 2650',
  )

  await expect(page.getByText('Visor 3D no disponible')).toBeVisible()
  await expect(page.locator('#visor-3d canvas')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ocultar vista 3D' })).toBeVisible()
  await expect(tarjetaCategoria(page, 'Procesador')).toContainText('AMD 2650')
  await page.screenshot({ path: testInfo.outputPath('armador-sin-webgl.png') })
})
