/**
 * Pruebas Playwright de los filtros del catálogo (ui-review).
 *
 * Verifican el riel compacto de escritorio, el apilado móvil sin
 * desbordamiento horizontal, que los filtros dinámicos de la categoría sigan
 * intactos y que la lista se actualice sin botón. Solo leen el catálogo: no
 * escriben datos.
 */
import { expect, test, type Locator, type Page } from 'playwright/test'

async function abrirCatalogo(page: Page, busqueda = 'categoria=cpu') {
  await page.goto(`/catalogo?${busqueda}`)
  await expect(
    page.getByRole('heading', { name: 'Piezas para tu configuración' }),
  ).toBeVisible()
}

function campo(page: Page, etiqueta: string): Locator {
  return page.getByLabel(etiqueta, { exact: true })
}

function controlesDelFormulario(page: Page): Locator[] {
  return [
    campo(page, 'Buscar en procesador'),
    campo(page, 'Marca'),
    campo(page, 'Socket'),
    campo(page, 'Precio mínimo (USD)'),
    campo(page, 'Precio máximo (USD)'),
    campo(page, 'Ordenar por'),
  ]
}

async function cajasDeControles(page: Page) {
  const cajas: Array<{ x: number; y: number; width: number; height: number }> = []
  for (const control of controlesDelFormulario(page)) {
    await expect(control).toBeVisible()
    const caja = await control.boundingBox()
    expect(caja).not.toBeNull()
    cajas.push(caja!)
  }
  return cajas
}

async function sinDesbordamientoHorizontal(page: Page) {
  const medidas = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(medidas.scrollWidth).toBeLessThanOrEqual(medidas.clientWidth + 1)
}

test('escritorio: riel de filtros a la izquierda y resultados a la derecha', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'solo escritorio')
  await abrirCatalogo(page)

  const riel = page.getByRole('complementary', { name: 'Filtros' })
  await expect(riel).toBeVisible()
  await expect(page.locator('form')).toBeVisible()

  const cajaRiel = await riel.boundingBox()
  const cajaResultados = await page
    .getByRole('heading', { name: 'Resultados' })
    .boundingBox()
  expect(cajaRiel).not.toBeNull()
  expect(cajaResultados).not.toBeNull()
  expect(cajaRiel!.x + cajaRiel!.width).toBeLessThan(cajaResultados!.x)
  expect(cajaRiel!.height).toBeLessThan(760)

  await page.screenshot({ path: testInfo.outputPath('catalogo-filtros-escritorio.png') })
})

test('escritorio 1024: riel compacto y sin desbordamiento horizontal', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio-compacto', 'solo 1024')

  await abrirCatalogo(page)
  await expect(page.locator('form')).toBeVisible()
  await sinDesbordamientoHorizontal(page)

  const cajas = await cajasDeControles(page)
  const ventana = page.viewportSize()
  expect(ventana).not.toBeNull()
  for (const caja of cajas) {
    expect(caja.x).toBeGreaterThanOrEqual(0)
    expect(caja.x + caja.width).toBeLessThanOrEqual(ventana!.width + 1)
  }

  const cajaRiel = await page.getByRole('complementary', { name: 'Filtros' }).boundingBox()
  expect(cajaRiel).not.toBeNull()
  expect(cajaRiel!.height).toBeLessThan(760)

  await page.screenshot({
    path: testInfo.outputPath('catalogo-filtros-escritorio-1024.png'),
    fullPage: true,
  })
})

test('móvil: filtros apilados sin desbordamiento horizontal', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'solo móvil')
  await abrirCatalogo(page)

  const formulario = page.locator('form')
  await expect(formulario).toBeVisible()
  for (const control of controlesDelFormulario(page)) {
    await expect(control).toBeVisible()
  }

  await sinDesbordamientoHorizontal(page)

  const ventana = page.viewportSize()
  expect(ventana).not.toBeNull()
  for (const caja of await cajasDeControles(page)) {
    expect(caja.x).toBeGreaterThanOrEqual(0)
    expect(caja.x + caja.width).toBeLessThanOrEqual(ventana!.width + 1)
  }

  await page.screenshot({
    path: testInfo.outputPath('catalogo-filtros-movil.png'),
    fullPage: true,
  })
})

test('filtros dinámicos por categoría siguen intactos', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('escritorio'), 'solo escritorio')

  await abrirCatalogo(page, 'categoria=cpu')
  await expect(campo(page, 'Socket')).toBeVisible()
  await expect(campo(page, 'Tipo de memoria')).toHaveCount(0)

  await abrirCatalogo(page, 'categoria=gpu')
  await expect(campo(page, 'Socket')).toHaveCount(0)
  await expect(campo(page, 'Tipo de memoria')).toHaveCount(0)

  await abrirCatalogo(page, 'categoria=memory')
  await expect(campo(page, 'Tipo de memoria')).toBeVisible()
  await expect(campo(page, 'Socket')).toHaveCount(0)
})

test('los filtros se aplican sin botón y quedan en la URL', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('escritorio'), 'solo escritorio')
  await abrirCatalogo(page)

  await campo(page, 'Marca').fill('AMD')

  await expect(page).toHaveURL(/marca=AMD/)
  await expect(page.getByRole('list', { name: 'Filtros activos' })).toContainText('Marca: AMD')

  await page.getByRole('button', { name: 'Limpiar filtros' }).click()
  await expect(campo(page, 'Marca')).toHaveValue('')
  await expect(page).not.toHaveURL(/marca=/)
})
