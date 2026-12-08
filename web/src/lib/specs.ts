/**
 * Especificaciones legibles de una pieza (spec 3.2).
 *
 * Solo traduce y formatea lo que devuelve la API. Un valor ausente se muestra
 * como "Sin dato": nunca se completa por suposición.
 */
import type { components } from '../api/schema'

type ComponentSpecs = components['schemas']['ComponentSpecs']
type PowerConnector = components['schemas']['PowerConnector']

/** Una fila de la tabla de especificaciones. */
export interface FilaEspecificacion {
  etiqueta: string
  valor: string
}

const SIN_DATO = 'Sin dato'

const ETIQUETAS_CAMPO: Record<string, string> = {
  model_key: 'Modelo 3D',
  reference_price: 'Precio de referencia',
  power_connectors: 'Conectores de energía',
  socket: 'Socket',
  tdp_w: 'Consumo típico',
  integrated_graphics: 'Gráficos integrados',
  memory_type: 'Tipo de memoria',
  form_factor: 'Formato',
  memory_slots: 'Ranuras de memoria',
  max_memory_gb: 'Memoria máxima',
  m2_slots: 'Ranuras M.2',
  sata_ports: 'Puertos SATA',
  module_count: 'Módulos del kit',
  capacity_gb: 'Capacidad',
  speed_mhz: 'Velocidad',
  lighting: 'Iluminación RGB',
  chip_manufacturer: 'Fabricante del chip',
  length_mm: 'Longitud',
  power_consumption_w: 'Consumo',
  supported_motherboard_form_factors: 'Formatos de placa admitidos',
  max_gpu_length_mm: 'Longitud máxima de GPU',
  max_cooler_height_mm: 'Altura máxima de cooler',
  supported_radiators_mm: 'Radiadores admitidos',
  wattage_w: 'Potencia',
  efficiency_certification: 'Certificación de eficiencia',
  cooler_type: 'Tipo de cooler',
  air_height_mm: 'Altura del cooler',
  radiator_size_mm: 'Tamaño del radiador',
  supported_sockets: 'Sockets admitidos',
  interface: 'Interfaz',
}

/** Nombre en español de un campo que la fuente no trajo. */
export function etiquetaCampo(campo: string): string {
  return ETIQUETAS_CAMPO[campo] ?? campo
}

function texto(valor: string | null | undefined): string {
  if (typeof valor !== 'string') {
    return SIN_DATO
  }
  const limpio = valor.trim()
  return limpio === '' ? SIN_DATO : limpio
}

function numero(valor: number | null | undefined, unidad?: string): string {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    return SIN_DATO
  }
  return unidad === undefined ? String(valor) : `${valor} ${unidad}`
}

function booleano(valor: boolean | null | undefined): string {
  if (valor === true) {
    return 'Sí'
  }
  if (valor === false) {
    return 'No'
  }
  return SIN_DATO
}

function lista(valores: readonly (string | number)[] | null | undefined, unidad?: string): string {
  if (!Array.isArray(valores) || valores.length === 0) {
    return SIN_DATO
  }
  return valores
    .map((valor) => (unidad === undefined ? String(valor) : `${valor} ${unidad}`))
    .join(', ')
}

function fila(etiqueta: string, valor: string): FilaEspecificacion {
  return { etiqueta, valor }
}

/** Filas de especificaciones según la categoría de la pieza. */
export function filasEspecificacion(
  specs: ComponentSpecs,
  conectores: readonly PowerConnector[] = [],
): FilaEspecificacion[] {
  const filas: FilaEspecificacion[] = []

  if ('tdp_w' in specs) {
    filas.push(
      fila('Socket', texto(specs.socket)),
      fila('Consumo típico', numero(specs.tdp_w, 'W')),
      fila('Gráficos integrados', texto(specs.integrated_graphics)),
    )
  } else if ('memory_slots' in specs) {
    filas.push(
      fila('Socket', texto(specs.socket)),
      fila('Tipo de memoria', texto(specs.memory_type)),
      fila('Formato', texto(specs.form_factor)),
      fila('Ranuras de memoria', numero(specs.memory_slots)),
      fila('Memoria máxima', numero(specs.max_memory_gb, 'GB')),
      fila('Ranuras M.2', numero(specs.m2_slots)),
      fila('Puertos SATA', numero(specs.sata_ports)),
    )
  } else if ('capacity_gb' in specs) {
    filas.push(
      fila('Tipo de memoria', texto(specs.memory_type)),
      fila('Módulos del kit', numero(specs.module_count)),
      fila('Capacidad', numero(specs.capacity_gb, 'GB')),
      fila('Velocidad', numero(specs.speed_mhz, 'MHz')),
      fila('Iluminación RGB', booleano(specs.lighting)),
    )
  } else if ('chip_manufacturer' in specs) {
    filas.push(
      fila('Fabricante del chip', texto(specs.chip_manufacturer)),
      fila('Longitud', numero(specs.length_mm, 'mm')),
      fila('Consumo', numero(specs.power_consumption_w, 'W')),
    )
  } else if ('max_gpu_length_mm' in specs) {
    filas.push(
      fila(
        'Formatos de placa admitidos',
        lista(specs.supported_motherboard_form_factors),
      ),
      fila('Longitud máxima de GPU', numero(specs.max_gpu_length_mm, 'mm')),
      fila('Altura máxima de cooler', numero(specs.max_cooler_height_mm, 'mm')),
      fila('Radiadores admitidos', lista(specs.supported_radiators_mm, 'mm')),
    )
  } else if ('wattage_w' in specs) {
    filas.push(
      fila('Potencia', numero(specs.wattage_w, 'W')),
      fila('Certificación de eficiencia', texto(specs.efficiency_certification)),
    )
  } else if ('cooler_type' in specs) {
    filas.push(
      fila('Tipo de cooler', texto(specs.cooler_type)),
      fila('Altura del cooler', numero(specs.air_height_mm, 'mm')),
      fila('Tamaño del radiador', numero(specs.radiator_size_mm, 'mm')),
      fila('Sockets admitidos', lista(specs.supported_sockets)),
    )
  } else {
    filas.push(
      fila('Interfaz', texto(specs.interface)),
      fila('Formato', texto(specs.form_factor)),
    )
  }

  if (conectores.length > 0) {
    filas.push(
      fila(
        'Conectores de energía',
        conectores.map((conector) => `${conector.quantity} × ${conector.connector_type}`).join(', '),
      ),
    )
  }

  return filas
}
