/**
 * De la configuración del armador a las piezas del visor (spec 4.3).
 *
 * Módulo sin dependencias de `three` ni del DOM: decide qué modelo usa cada
 * pieza, en qué anclaje del paquete se monta y en qué ranura va cada unidad.
 * Los datos de las piezas llegan del armador; aquí no hay nombres, precios ni
 * reglas de compatibilidad. El visor solo aplica estas colocaciones.
 */
import type { Categoria } from '../lib/categories'
import { resolverClave, type ClaveModelo } from './registro'

/** Pieza mínima que necesita el visor, tomada de la configuración en curso. */
export interface PiezaConfiguracion {
  category: Categoria
  quantity: number
  model_key?: string | null
}

/** Anclaje del paquete de modelos donde se monta una pieza. */
export type Anclaje =
  | { tipo: 'gabinete' }
  | { tipo: 'placa' }
  | { tipo: 'cpu' }
  | { tipo: 'gpu' }
  | { tipo: 'fuente' }
  | { tipo: 'ram'; ranura: number }
  | { tipo: 'm2'; indice: number }
  | { tipo: 'sata'; indice: number }

/** Pieza resuelta: modelo a cargar y anclaje donde se coloca. */
export interface PiezaEnVisor {
  clave: ClaveModelo
  categoria: Categoria
  anclaje: Anclaje
}

/**
 * Orden de ranuras de RAM para 1 a 4 módulos: A2, B2, A1 y B1.
 *
 * Con dos módulos se usan A2 y B2 (doble canal) y con cuatro, todas.
 */
export const RANURAS_RAM = [1, 3, 0, 2] as const

/** Ranuras físicas de RAM que modela la placa (A1, A2, B1, B2). */
export const MAX_MODULOS_RAM = RANURAS_RAM.length

/**
 * Formato de una unidad de almacenamiento: tarjeta sobre la placa (M.2 y
 * mSATA) o unidad de 2.5"/3.5" en la bandeja del gabinete.
 */
export type FormatoAlmacenamiento = 'placa' | 'bahia'

/** Clasifica una clave de almacenamiento por su formato físico. */
export function formatoAlmacenamiento(clave: ClaveModelo): FormatoAlmacenamiento {
  return clave === 'ssd_m2_nvme' || clave === 'ssd_m2_sata' || clave === 'ssd_msata'
    ? 'placa'
    : 'bahia'
}

/**
 * Resuelve las piezas que el visor debe mostrar.
 *
 * - Cada pieza elegida se dibuja en su anclaje; la categoría ausente no deja
 *   hueco ni se sustituye por una pieza que el armador no tenga.
 * - Los módulos de RAM se reparten en las ranuras del orden A2, B2, A1, B1.
 * - Las unidades de almacenamiento se numeran por formato para darles sitio.
 */
export function piezasEnVisor(
  piezas: readonly PiezaConfiguracion[],
): PiezaEnVisor[] {
  const resultado: PiezaEnVisor[] = []
  let modulosRam = 0
  let tarjetas = 0
  let bahias = 0

  const gabinete = piezas.find((pieza) => pieza.category === 'case')
  if (gabinete !== undefined) {
    resultado.push({
      clave: resolverClave(gabinete.model_key, 'case'),
      categoria: 'case',
      anclaje: { tipo: 'gabinete' },
    })
  }

  for (const pieza of piezas) {
    const clave = resolverClave(pieza.model_key, pieza.category)
    if (pieza.category === 'memory') {
      const cantidad = Math.min(
        Math.max(Math.trunc(pieza.quantity) || 1, 1),
        MAX_MODULOS_RAM,
      )
      for (let i = 0; i < cantidad && modulosRam < MAX_MODULOS_RAM; i += 1) {
        resultado.push({
          clave,
          categoria: 'memory',
          anclaje: { tipo: 'ram', ranura: RANURAS_RAM[modulosRam] },
        })
        modulosRam += 1
      }
      continue
    }
    if (pieza.category === 'storage') {
      const formato = formatoAlmacenamiento(clave)
      const cantidad = Math.max(Math.trunc(pieza.quantity) || 1, 1)
      for (let i = 0; i < cantidad; i += 1) {
        if (formato === 'placa') {
          resultado.push({
            clave,
            categoria: 'storage',
            anclaje: { tipo: 'm2', indice: tarjetas },
          })
          tarjetas += 1
        } else {
          resultado.push({
            clave,
            categoria: 'storage',
            anclaje: { tipo: 'sata', indice: bahias },
          })
          bahias += 1
        }
      }
      continue
    }
    if (
      pieza.category === 'motherboard' ||
      pieza.category === 'cpu' ||
      pieza.category === 'gpu' ||
      pieza.category === 'cooler' ||
      pieza.category === 'psu'
    ) {
      resultado.push({
        clave,
        categoria: pieza.category,
        anclaje:
          pieza.category === 'motherboard'
            ? { tipo: 'placa' }
            : pieza.category === 'cpu' || pieza.category === 'cooler'
              ? { tipo: 'cpu' }
              : pieza.category === 'gpu'
                ? { tipo: 'gpu' }
                : { tipo: 'fuente' },
      })
    }
  }

  return resultado
}

/** Firma estable de una lista resuelta; cambia cuando cambia lo dibujado. */
export function firmaPiezas(piezas: readonly PiezaEnVisor[]): string {
  return piezas
    .map((pieza) => `${pieza.clave}:${pieza.anclaje.tipo}:${'indice' in pieza.anclaje ? pieza.anclaje.indice : 'ranura' in pieza.anclaje ? pieza.anclaje.ranura : ''}`)
    .join('|')
}
