/**
 * Catálogo de modelos 3D integrados en la web (spec 4.1).
 *
 * Solo guarda metadatos y cargadores diferidos. Los módulos de `./modelos/`
 * dependen de `three` y del DOM, así que nunca se importan en el servidor:
 * cada cargador se ejecuta cuando el visor ya está en el navegador.
 */
import type { Object3D } from 'three'
import type { Categoria } from '../lib/categories'

/** Claves de modelo publicadas por el paquete `modelos/` (anexo A y spec 1.7). */
export const MODELOS_3D = [
  { clave: 'mobo_asus', categoria: 'motherboard', etiqueta: 'Placa ASUS' },
  { clave: 'mobo_msi', categoria: 'motherboard', etiqueta: 'Placa MSI' },
  { clave: 'mobo_gigabyte', categoria: 'motherboard', etiqueta: 'Placa Gigabyte' },
  { clave: 'mobo_asrock', categoria: 'motherboard', etiqueta: 'Placa ASRock' },
  { clave: 'mobo_intel', categoria: 'motherboard', etiqueta: 'Placa Intel' },
  { clave: 'mobo_evga', categoria: 'motherboard', etiqueta: 'Placa EVGA' },
  { clave: 'mobo_zotac', categoria: 'motherboard', etiqueta: 'Placa Zotac' },
  { clave: 'mobo_nzxt', categoria: 'motherboard', etiqueta: 'Placa NZXT' },
  { clave: 'mobo_generic', categoria: 'motherboard', etiqueta: 'Placa genérica' },
  { clave: 'cpu_amd', categoria: 'cpu', etiqueta: 'Procesador AMD' },
  { clave: 'cpu_intel', categoria: 'cpu', etiqueta: 'Procesador Intel' },
  { clave: 'cpu_generic', categoria: 'cpu', etiqueta: 'Procesador genérico' },
  { clave: 'gpu_nvidia', categoria: 'gpu', etiqueta: 'Tarjeta NVIDIA' },
  { clave: 'gpu_amd', categoria: 'gpu', etiqueta: 'Tarjeta AMD' },
  { clave: 'gpu_generic', categoria: 'gpu', etiqueta: 'Tarjeta genérica' },
  { clave: 'ram_rgb', categoria: 'memory', etiqueta: 'Memoria con RGB' },
  { clave: 'ram_norgb', categoria: 'memory', etiqueta: 'Memoria sin RGB' },
  { clave: 'ram_generic', categoria: 'memory', etiqueta: 'Memoria genérica' },
  { clave: 'cooler_air', categoria: 'cooler', etiqueta: 'Cooler de aire' },
  { clave: 'cooler_liquid', categoria: 'cooler', etiqueta: 'Cooler líquido' },
  { clave: 'cooler_generic', categoria: 'cooler', etiqueta: 'Cooler genérico' },
  { clave: 'case_midtower', categoria: 'case', etiqueta: 'Gabinete media torre' },
  { clave: 'psu_generic', categoria: 'psu', etiqueta: 'Fuente genérica' },
  { clave: 'ssd_m2_nvme', categoria: 'storage', etiqueta: 'SSD M.2 NVMe' },
  { clave: 'ssd_sata_25', categoria: 'storage', etiqueta: 'SSD SATA 2.5"' },
  { clave: 'ssd_m2_sata', categoria: 'storage', etiqueta: 'SSD M.2 SATA' },
  { clave: 'ssd_msata', categoria: 'storage', etiqueta: 'SSD mSATA' },
  { clave: 'hdd_35', categoria: 'storage', etiqueta: 'Disco 3.5"' },
  { clave: 'storage_generic', categoria: 'storage', etiqueta: 'Almacenamiento genérico' },
] as const satisfies readonly {
  clave: string
  categoria: Categoria
  etiqueta: string
}[]

/** Clave de modelo 3D válida. */
export type ClaveModelo = (typeof MODELOS_3D)[number]['clave']

/** Metadatos de un modelo del paquete. */
export interface Modelo3D {
  clave: ClaveModelo
  categoria: Categoria
  etiqueta: string
}

/** Construye un objeto de three.js con el modelo pedido. */
type Cargador = () => Promise<Object3D>

const CARGADORES: Record<ClaveModelo, Cargador> = {
  mobo_asus: async () => (await import('./modelos/models.js')).buildMotherboard('ASUS', 'AM5'),
  mobo_msi: async () => (await import('./modelos/models.js')).buildMotherboard('MSI', 'AM5'),
  mobo_gigabyte: async () => (await import('./modelos/M7_mobo_gigabyte/mobo_gigabyte.js')).buildMotherboardGigabyte('AM5', 'ATX'),
  mobo_asrock: async () => (await import('./modelos/M8_mobo_asrock/mobo_asrock.js')).buildMotherboardASRock('AM5', 'ATX'),
  mobo_intel: async () => (await import('./modelos/M9_mobo_intel/mobo_intel.js')).buildMotherboardIntel('LGA1700', 'ATX'),
  mobo_evga: async () => (await import('./modelos/M10_mobo_evga/mobo_evga.js')).buildMotherboardEVGA('AM5', 'ATX'),
  mobo_zotac: async () => (await import('./modelos/M11_mobo_zotac/mobo_zotac.js')).buildMotherboardZotac('AM5', 'ATX'),
  mobo_nzxt: async () => (await import('./modelos/M12_mobo_nzxt/mobo_nzxt.js')).buildMotherboardNZXT('AM5', 'ATX'),
  mobo_generic: async () => (await import('./modelos/M1_mobo_generic/mobo_generic.js')).buildMotherboardGeneric('AM5', 'ATX'),
  cpu_amd: async () => (await import('./modelos/models.js')).buildCPU('AMD'),
  cpu_intel: async () => (await import('./modelos/models.js')).buildCPU('Intel'),
  cpu_generic: async () => (await import('./modelos/M2_cpu_generic/cpu_generic.js')).buildCPUGeneric('AM5'),
  gpu_nvidia: async () => (await import('./modelos/gpu.js')).buildGPU('NVIDIA'),
  gpu_amd: async () => (await import('./modelos/gpu.js')).buildGPU('AMD'),
  gpu_generic: async () => (await import('./modelos/M3_gpu_generic/gpu_generic.js')).buildGPUGeneric(),
  ram_rgb: async () => (await import('./modelos/ram.js')).buildRAM('RGB', 0),
  ram_norgb: async () => (await import('./modelos/ram.js')).buildRAM('NORGB', 0),
  ram_generic: async () => (await import('./modelos/M4_ram_generic/ram_generic.js')).buildRAMGeneric(0),
  cooler_air: async () => (await import('./modelos/cooler.js')).buildCooler('AIR'),
  cooler_liquid: async () => (await import('./modelos/cooler.js')).buildCooler('LIQUID'),
  cooler_generic: async () => (await import('./modelos/M5_cooler_generic/cooler_generic.js')).buildCoolerGeneric(),
  case_midtower: async () => (await import('./modelos/case.js')).buildCase(),
  psu_generic: async () => (await import('./modelos/case.js')).buildPSU(),
  ssd_m2_nvme: async () => (await import('./modelos/ssd.js')).buildM2(),
  ssd_sata_25: async () => (await import('./modelos/ssd.js')).buildSATA(),
  ssd_m2_sata: async () => (await import('./modelos/M14_ssd_m2_sata/ssd_m2sata.js')).buildM2Sata(),
  ssd_msata: async () => (await import('./modelos/M15_ssd_msata/ssd_msata.js')).buildMSATA(),
  hdd_35: async () => (await import('./modelos/M13_hdd_35/hdd_35.js')).buildHDD35(),
  storage_generic: async () => (await import('./modelos/M6_storage_generic/storage_generic.js')).buildStorageGeneric(),
}

/** `true` si la clave pertenece al paquete de modelos. */
export function esClaveModelo(valor: string): valor is ClaveModelo {
  return MODELOS_3D.some((modelo) => modelo.clave === valor)
}

/**
 * Etiqueta en español del modelo 3D. Describe el tipo de pieza que representa,
 * no el producto del catálogo. Una clave desconocida devuelve la clave tal
 * cual: nunca inventa un nombre comercial.
 */
export function etiquetaModelo(clave: ClaveModelo): string {
  return MODELOS_3D.find((modelo) => modelo.clave === clave)?.etiqueta ?? clave
}

/** Clave genérica de respaldo por categoría (anexo A y spec 1.7). */
export const CLAVE_GENERICA: Record<Categoria, ClaveModelo> = {
  motherboard: 'mobo_generic',
  cpu: 'cpu_generic',
  gpu: 'gpu_generic',
  memory: 'ram_generic',
  cooler: 'cooler_generic',
  case: 'case_midtower',
  psu: 'psu_generic',
  storage: 'storage_generic',
}

/**
 * Resuelve el `model_key` de una pieza.
 *
 * Si la clave no existe en el paquete, devuelve el genérico de su categoría:
 * ninguna pieza queda sin representación en el visor.
 */
export function resolverClave(clave: string | null | undefined, categoria: Categoria): ClaveModelo {
  if (clave !== null && clave !== undefined && esClaveModelo(clave)) {
    return clave
  }
  return CLAVE_GENERICA[categoria]
}

/** Carga el modelo pedido. Solo se llama desde el navegador. */
export async function cargarModelo(clave: ClaveModelo): Promise<Object3D> {
  return CARGADORES[clave]()
}
