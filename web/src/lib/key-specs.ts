/**
 * Especificaciones clave del listado del modal (ui-review).
 *
 * Solo traduce etiquetas y agrega unidades a los valores que entrega la API.
 * Los campos sin dato no se inventan: se omiten. Nunca se completa un valor.
 */
import type { components } from '../api/schema'

type KeySpec = components['schemas']['KeySpec']

/** Especificación ya lista para mostrarse como chip. */
export interface EspecificacionClave {
  campo: string
  etiqueta: string
  valor: string
}

/** Máximo de chips por tarjeta para que el modal siga siendo compacto. */
export const MAX_ESPECIFICACIONES_CLAVE = 4

const ETIQUETAS: Record<string, string> = {
  socket: 'Socket',
  tdp_w: 'TDP',
  integrated_graphics: 'Gráficos',
  memory_type: 'Memoria',
  form_factor: 'Formato',
  memory_slots: 'Ranuras',
  capacity_gb: 'Capacidad',
  speed_mhz: 'Velocidad',
  module_count: 'Módulos',
  chip_manufacturer: 'Chip',
  length_mm: 'Largo',
  power_consumption_w: 'Consumo',
  supported_motherboard_form_factors: 'Formatos',
  max_gpu_length_mm: 'GPU máx.',
  max_cooler_height_mm: 'Cooler máx.',
  supported_radiators_mm: 'Radiadores',
  wattage_w: 'Potencia',
  efficiency_certification: 'Certificación',
  cooler_type: 'Tipo',
  air_height_mm: 'Altura',
  radiator_size_mm: 'Radiador',
  supported_sockets: 'Sockets',
  interface: 'Interfaz',
}

const UNIDADES: Record<string, string> = {
  tdp_w: 'W',
  capacity_gb: 'GB',
  speed_mhz: 'MHz',
  length_mm: 'mm',
  power_consumption_w: 'W',
  max_gpu_length_mm: 'mm',
  max_cooler_height_mm: 'mm',
  supported_radiators_mm: 'mm',
  wattage_w: 'W',
  air_height_mm: 'mm',
  radiator_size_mm: 'mm',
}

function etiqueta(campo: string): string {
  return ETIQUETAS[campo] ?? campo.replaceAll('_', ' ')
}

function textoDe(valor: KeySpec['value']): string | null {
  if (typeof valor === 'string') {
    const limpio = valor.trim()
    return limpio === '' ? null : limpio
  }
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? String(valor) : null
  }
  if (!Array.isArray(valor) || valor.length === 0) {
    return null
  }

  const partes = valor.flatMap((item) => {
    if (typeof item === 'number') {
      return Number.isFinite(item) ? [String(item)] : []
    }
    if (typeof item !== 'string') {
      return []
    }
    const limpio = item.trim()
    return limpio === '' ? [] : [limpio]
  })
  return partes.length === 0 ? null : partes.join(', ')
}

/**
 * Convierte `key_specs` en chips legibles.
 *
 * Tolera respuestas sin el campo, valores nulos o vacíos, campos repetidos y
 * más de cuatro especificaciones. En todos los casos devuelve solo datos reales.
 */
export function especificacionesClave(
  specs: readonly KeySpec[] | null | undefined,
): EspecificacionClave[] {
  if (!Array.isArray(specs)) {
    return []
  }

  const resultado: EspecificacionClave[] = []
  const vistos = new Set<string>()

  for (const spec of specs) {
    if (spec === null || typeof spec !== 'object' || typeof spec.field !== 'string') {
      continue
    }
    if (spec.field === '' || vistos.has(spec.field)) {
      continue
    }

    const valor = textoDe(spec.value)
    if (valor === null) {
      continue
    }

    const unidad = UNIDADES[spec.field]
    resultado.push({
      campo: spec.field,
      etiqueta: etiqueta(spec.field),
      valor: unidad === undefined ? valor : `${valor} ${unidad}`,
    })
    vistos.add(spec.field)

    if (resultado.length === MAX_ESPECIFICACIONES_CLAVE) {
      break
    }
  }

  return resultado
}
