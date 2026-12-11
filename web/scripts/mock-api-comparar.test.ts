import { expect, test } from 'bun:test'
import type { components } from '../src/api/schema'
import {
  CONFIGURACIONES,
  construirInforme,
  respuestaComparacion,
} from './mock-api-comparar'

type ValueConfigurationInput = components['schemas']['ValueConfigurationInput']

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

function solicitud(ids: readonly string[]): ValueConfigurationInput[] {
  return ids.map((id, indice) => {
    const guardada = CONFIGURACIONES[id]
    if (guardada === undefined) {
      throw new Error(`Falta la configuración de ejemplo ${id}`)
    }
    return {
      label: `Configuración ${indice + 1}`,
      components: guardada.components.map((pieza) => ({
        category: pieza.category,
        component_id: pieza.component.id,
        quantity: pieza.quantity,
      })),
    }
  })
}

test('una configuración devuelve un solo informe con su etiqueta y sus piezas', () => {
  const informe = construirInforme(solicitud([A]))

  expect(informe.configurations).toHaveLength(1)
  expect(informe.configurations[0]?.label).toBe('Configuración 1')
  expect(informe.configurations[0]?.total_price).toBe(1245.6)
  expect(informe.configurations[0]?.performance[0]?.name).toBe('Ryzen 7 7800X3D')
})

test('dos configuraciones devuelven dos informes en el orden solicitado', () => {
  const informe = construirInforme(solicitud([A, B]))

  expect(informe.configurations).toHaveLength(2)
  expect(informe.configurations.map((reporte) => reporte.label)).toEqual([
    'Configuración 1',
    'Configuración 2',
  ])
  expect(informe.configurations.map((reporte) => reporte.total_price)).toEqual([
    1245.6, 985.4,
  ])
})

test('quitar la primera configuración devuelve solo la segunda', () => {
  const informe = construirInforme(solicitud([B]))

  expect(informe.configurations).toHaveLength(1)
  expect(informe.configurations[0]?.performance.map((pieza) => pieza.name)).toEqual([
    'Core i5-13400F',
    'Radeon RX 7600',
  ])
  expect(informe.configurations[0]?.total_price).toBe(985.4)
})

test('el modo error conserva su respuesta 500', async () => {
  const respuesta = respuestaComparacion('error', solicitud([A]))

  expect(respuesta.status).toBe(500)
  expect(await respuesta.json()).toEqual({
    code: 'internal',
    message: 'No se pudo comparar.',
  })
})
