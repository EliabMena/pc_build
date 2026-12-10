/**
 * Pruebas Playwright de los filtros del catálogo (ui-review).
 *
 * Verifican el layout compacto de escritorio, el apilado móvil sin
 * desbordamiento horizontal y que los filtros dinámicos de la categoría
 * sigan intactos. Solo leen el catálogo: no escriben datos.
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
    page.getByRole('button', { name: 'Aplicar filtros' }),
  ]
}

test('escritorio: filtros en una línea horizontal y formulario compacto', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'solo escritorio')
  await abrirCatalogo(page)

  const formulario = page.locator('form')
  await expect(formulario).toBeVisible()

  const cajas: Array<{ x: number; y: number; width: number; height: number }> = []
  for (const control of controlesDelFormulario(page)) {
    await expect(control).toBeVisible()
    const caja = await control.boundingBox()
    expect(caja).not.toBeNull()
    cajas.push(caja!)
  }

  const arriba = Math.min(...cajas.map((caja) => caja.y))
  const abajo = Math.max(...cajas.map((caja) => caja.y))
  expect(abajo - arriba).toBeLessThanOrEqual(2)

  const cajaFormulario = await formulario.boundingBox()
  expect(cajaFormulario).not.toBeNull()
  expect(cajaFormulario!.height).toBeLessThan(240)

  await page.screenshot({ path: testInfo.outputPath('catalogo-filtros-escritorio.png') })
})

test('móvil: filtros apilados sin desbordamiento horizontal', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'solo móvil')
  await abrirCatalogo(page)

  const formulario = page.locator('form')
  await expect(formulario).toBeVisible()
  for (const control of controlesDelFormulario(page)) {
    await expect(control).toBeVisible()
  }

  const medidas = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(medidas.scrollWidth).toBeLessThanOrEqual(medidas.clientWidth + 1)

  const ventana = page.viewportSize()
  expect(ventana).not.toBeNull()
  for (const control of controlesDelFormulario(page)) {
    const caja = await control.boundingBox()
    expect(caja).not.toBeNull()
    expect(caja!.x).toBeGreaterThanOrEqual(0)
    expect(caja!.x + caja!.width).toBeLessThanOrEqual(ventana!.width + 1)
  }

  await page.screenshot({
    path: testInfo.outputPath('catalogo-filtros-movil.png'),
    fullPage: true,
  })
})

test('filtros dinámicos por categoría siguen intactos', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'solo escritorio')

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

test('aplicar filtros conserva el comportamiento y los chips activos', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'solo escritorio')
  await abrirCatalogo(page)

  await campo(page, 'Marca').fill('AMD')
  await page.getByRole('button', { name: 'Aplicar filtros' }).click()

  await expect(page).toHaveURL(/marca=AMD/)
  await expect(page.getByRole('list', { name: 'Filtros activos' })).toContainText('Marca: AMD')
})
