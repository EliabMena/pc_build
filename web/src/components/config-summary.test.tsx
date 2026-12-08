import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ResumenConfiguracion } from './config-summary'

const resumenVacio = {
  total_price: null,
  price_complete: true,
  missing_prices: [],
  estimated_consumption_w: null,
  consumption_complete: false,
  consumption_partial: true,
  missing_consumption: [],
}

test('resumen vacío no dice que todas las piezas tienen precio', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenConfiguracion, { resumen: resumenVacio, piezasCount: 0 }),
  )

  expect(html).toContain('Agrega piezas para ver el resumen.')
  expect(html).not.toContain('Todas las piezas tienen precio')
})

test('resumen en carga indica que consulta a la API', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenConfiguracion, {
      resumen: null,
      piezasCount: 2,
      estado: 'cargando',
    }),
  )

  expect(html).toContain('Consultando…')
  expect(html).toContain('role="status"')
  expect(html).not.toContain('Guarda la configuración')
  expect(html).not.toContain('Sin precio')
  expect(html).not.toContain('Sin dato')
})

test('resumen fallido indica que los datos no están disponibles', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenConfiguracion, {
      resumen: null,
      piezasCount: 2,
      estado: 'error',
    }),
  )

  expect(html).toContain('No disponible')
  expect(html).toContain('role="alert"')
  expect(html).not.toContain('falta el precio')
  expect(html).not.toContain('Sin precio')
  expect(html).not.toContain('Sin dato')
})

test('una sola columna apila las tarjetas en la barra lateral', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenConfiguracion, {
      resumen: resumenVacio,
      piezasCount: 0,
      columnas: 1,
    }),
  )

  expect(html).toContain('class="grid gap-gutter-md"')
  expect(html).not.toContain('sm:grid-cols-2')
})

test('muestra el consumo y el estado recibido de la API', () => {
  const html = renderToStaticMarkup(
    createElement(ResumenConfiguracion, {
      resumen: { ...resumenVacio, estimated_consumption_w: 215, consumption_partial: false },
      piezasCount: 2,
    }),
  )

  expect(html).toContain('215 W')
  expect(html).toContain('El cálculo cubre las piezas de la configuración.')
})
