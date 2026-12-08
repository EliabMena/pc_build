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
