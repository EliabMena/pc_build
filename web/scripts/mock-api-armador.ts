/**
 * API simulada para las pruebas Playwright del armador (ui-review).
 *
 * Es un fixture de prueba: no representa el catálogo real ni escribe en
 * PostgreSQL. Devuelve solo las piezas y respuestas que las pruebas necesitan,
 * de forma determinista, para no depender de una API externa ni de sus límites
 * de peticiones.
 */
interface KeySpecPrueba {
  field: string
  value: string | number | string[] | number[]
}

interface PiezaPrueba {
  id: number
  category: string
  brand: string
  name: string
  reference_price: number | null
  model_key: string | null
  key_specs?: KeySpecPrueba[]
}

interface LineaEntrada {
  category: string
  component_id: number
  quantity: number
}

const PIEZAS: readonly PiezaPrueba[] = [
  // Fixtures extra para que la lista del modal tenga desplazamiento interno.
  ...Array.from({ length: 8 }, (_, indice) => ({
    id: 1001 + indice,
    category: 'cpu',
    brand: 'AMD',
    name: `AMD ${1000 + indice}`,
    reference_price: null,
    model_key: 'cpu_amd',
    key_specs: [
      { field: 'socket', value: indice % 2 === 0 ? 'AM4' : 'AM5' },
      { field: 'tdp_w', value: 65 },
      { field: 'integrated_graphics', value: 'Radeon' },
    ],
  })),
  {
    id: 187,
    category: 'cpu',
    brand: 'AMD',
    name: 'AMD 2650',
    reference_price: null,
    model_key: 'cpu_amd',
    key_specs: [
      { field: 'socket', value: 'AM5' },
      { field: 'tdp_w', value: 105 },
      { field: 'integrated_graphics', value: 'Radeon' },
    ],
  },
  {
    id: 657,
    category: 'cpu',
    brand: 'AMD',
    name: 'AMD 3850',
    reference_price: 149.9,
    model_key: 'cpu_amd',
    key_specs: [
      { field: 'socket', value: 'AM5' },
      { field: 'tdp_w', value: 105 },
    ],
  },
  {
    id: 19999,
    category: 'gpu',
    brand: 'Asus',
    name: 'Asus Dual GeForce RTX 3060 V2 OC Edition',
    reference_price: 329.97,
    model_key: 'gpu_nvidia',
    key_specs: [
      { field: 'chip_manufacturer', value: 'NVIDIA' },
      { field: 'length_mm', value: 200 },
      { field: 'power_consumption_w', value: 170 },
    ],
  },
  {
    id: 41588,
    category: 'storage',
    brand: 'AMD',
    name: 'AMD RADEON-R7SSD-120G',
    reference_price: null,
    model_key: 'ssd_sata_25',
    key_specs: [
      { field: 'interface', value: 'SATA' },
      { field: 'form_factor', value: '2.5"' },
    ],
  },
  {
    id: 42017,
    category: 'storage',
    brand: 'AMD',
    name: 'AMD RADEON-R7SSD-240G',
    reference_price: null,
    model_key: 'ssd_sata_25',
  },
  {
    id: 40981,
    category: 'storage',
    brand: 'AMD',
    name: 'AMD RADEON-R7SSD-480G',
    reference_price: null,
    model_key: 'ssd_sata_25',
    key_specs: [
      { field: 'interface', value: 'SATA' },
      { field: 'form_factor', value: '2.5"' },
    ],
  },
]

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json' },
  })
}

function esLinea(valor: unknown): valor is LineaEntrada {
  if (typeof valor !== 'object' || valor === null) {
    return false
  }
  const linea = valor as Record<string, unknown>
  return (
    typeof linea['category'] === 'string' &&
    typeof linea['component_id'] === 'number' &&
    Number.isInteger(linea['component_id']) &&
    typeof linea['quantity'] === 'number' &&
    Number.isInteger(linea['quantity'])
  )
}

function lineasDelCuerpo(cuerpo: unknown): LineaEntrada[] | null {
  if (typeof cuerpo !== 'object' || cuerpo === null) {
    return null
  }
  const componentes = (cuerpo as Record<string, unknown>)['components']
  return Array.isArray(componentes) && componentes.every(esLinea) ? componentes : null
}

function resumenDe(pieza: PiezaPrueba) {
  const resumen = {
    id: pieza.id,
    category: pieza.category,
    brand: pieza.brand,
    name: pieza.name,
    reference_price: pieza.reference_price,
    model_key: pieza.model_key,
  }
  // Una pieza sin key_specs simula una respuesta antigua del listado.
  return pieza.key_specs === undefined ? resumen : { ...resumen, key_specs: pieza.key_specs }
}

function referenciaDe(pieza: PiezaPrueba) {
  return { category: pieza.category, component_id: pieza.id, name: pieza.name }
}

function componentesDe(lineas: readonly LineaEntrada[]) {
  return lineas.flatMap((linea) => {
    const pieza = PIEZAS.find((candidata) => candidata.id === linea.component_id)
    return pieza === undefined
      ? []
      : [
          {
            category: pieza.category,
            quantity: linea.quantity,
            modules: null,
            component: resumenDe(pieza),
          },
        ]
  })
}

function vistaPreviaDe(lineas: readonly LineaEntrada[]) {
  const componentes = componentesDe(lineas)
  return {
    components: componentes,
    summary: {
      total_price: null,
      price_complete: false,
      missing_prices: componentes.map((componente) => referenciaDe(componente.component)),
      estimated_consumption_w: null,
      consumption_complete: false,
      consumption_partial: true,
      missing_consumption: [],
    },
  }
}

function compatibilidadDe(lineas: readonly LineaEntrada[]) {
  const elegidas = lineas.flatMap((linea) => {
    const pieza = PIEZAS.find((candidata) => candidata.id === linea.component_id)
    return pieza === undefined ? [] : [referenciaDe(pieza)]
  })
  return {
    status: 'incompleta',
    results: [
      {
        rule: 1,
        code: 'configuracion_incompleta',
        severity: 'no_verificable',
        components: elegidas,
        message: 'Faltan piezas para confirmar la compatibilidad de la configuración.',
        missing_data: ['placa madre', 'gabinete', 'fuente'],
      },
    ],
    measurements: { gpu_clearance_mm: null, psu_margin_w: null },
    consumption: {
      status: 'no_verificable',
      base_w: null,
      uncertainty_margin_percent: 0,
      safety_margin_percent: 20,
      suggested_margin_percent: 50,
      minimum_w: null,
      suggested_w: null,
      estimated: true,
      parts: [],
      missing: [],
      notes: ['Faltan piezas para calcular el consumo.'],
    },
  }
}

/** Arranca la API simulada; con puerto 0 el sistema elige uno libre. */
export function iniciarApiSimulada(puerto = 0) {
  return Bun.serve({
    port: puerto,
    hostname: '127.0.0.1',
    async fetch(solicitud) {
      const url = new URL(solicitud.url)

      if (url.pathname === '/health') {
        return json({ status: 'ok', database: 'ok' })
      }

      if (url.pathname === '/components' && solicitud.method === 'GET') {
        const categoria = url.searchParams.get('category') ?? ''
        const busqueda = (url.searchParams.get('q') ?? '').trim().toLowerCase()
        const pagina = Math.max(Number(url.searchParams.get('page') ?? 1), 1)
        const tamano = Math.max(Number(url.searchParams.get('page_size') ?? 8), 1)
        const filtradas = PIEZAS.filter(
          (pieza) =>
            pieza.category === categoria &&
            (busqueda === '' || pieza.name.toLowerCase().includes(busqueda)),
        ).sort((a, b) => a.name.localeCompare(b.name))
        const inicio = (pagina - 1) * tamano
        return json({
          items: filtradas.slice(inicio, inicio + tamano).map(resumenDe),
          total: filtradas.length,
          page: pagina,
          page_size: tamano,
        })
      }

      if (url.pathname.startsWith('/components/')) {
        const id = Number(url.pathname.slice('/components/'.length))
        const pieza = PIEZAS.find((candidata) => candidata.id === id)
        if (pieza === undefined) {
          return json({ code: 'not_found', message: 'No se encontró la pieza.' }, 404)
        }
        return json({
          ...resumenDe(pieza),
          specs: {},
          power_connectors: [],
          missing_fields: [],
        })
      }

      if (
        (url.pathname === '/configurations/preview' || url.pathname === '/compatibility') &&
        solicitud.method === 'POST'
      ) {
        let cuerpo: unknown
        try {
          cuerpo = await solicitud.json()
        } catch {
          return json({ code: 'invalid_body', message: 'El cuerpo no es JSON válido.' }, 400)
        }
        const lineas = lineasDelCuerpo(cuerpo)
        if (lineas === null) {
          return json({ code: 'invalid_body', message: 'Faltan las piezas.' }, 400)
        }
        return json(
          url.pathname === '/compatibility'
            ? compatibilidadDe(lineas)
            : vistaPreviaDe(lineas),
        )
      }

      return json({ code: 'not_found', message: 'No se encontró el recurso.' }, 404)
    },
  })
}
