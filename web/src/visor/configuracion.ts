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
  /** Identificador de catálogo, solo para cruzar la vista previa de la API. */
  id?: number
  category: Categoria
  /** Para memoria son kits; para almacenamiento, unidades. */
  quantity: number
  model_key?: string | null
  /**
   * Módulos totales de RAM que publica la API (kits por módulos del kit).
   * `null` o ausente significa que la fuente no declara el dato.
   */
  modules?: number | null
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

/** Aviso de representación de la RAM; nunca declara compatibilidad. */
export type AvisoVisor =
  | { tipo: 'ram-sin-datos' }
  | { tipo: 'ram-representacion-incompleta'; modulos: number }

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
 * - Los módulos de RAM salen del total que publica la API, no de los kits: se
 *   reparten en las ranuras del orden A2, B2, A1, B1 y se limitan a las cuatro
 *   de la placa. Sin dato de módulos no se dibuja RAM ni se inventa cantidad.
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
      const modulos = modulosDeclarados(pieza.modules)
      if (modulos === null) {
        continue
      }
      for (let i = 0; i < modulos && modulosRam < MAX_MODULOS_RAM; i += 1) {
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

/**
 * Módulos totales válidos o `null` si la fuente no los declara.
 *
 * Un valor inválido se trata como dato ausente: el visor no completa la
 * cantidad a partir de los kits.
 */
function modulosDeclarados(valor: number | null | undefined): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 1
    ? valor
    : null
}

/**
 * Avisos sobre la RAM dibujada: falta de datos o representación incompleta
 * cuando hay más módulos que ranuras modeladas. No afirman compatibilidad.
 */
export function avisosVisor(
  piezas: readonly PiezaConfiguracion[],
): AvisoVisor[] {
  let sinDatos = false
  let declarados = 0
  for (const pieza of piezas) {
    if (pieza.category !== 'memory') {
      continue
    }
    const modulos = modulosDeclarados(pieza.modules)
    if (modulos === null) {
      sinDatos = true
    } else {
      declarados += modulos
    }
  }

  const avisos: AvisoVisor[] = []
  if (sinDatos) {
    avisos.push({ tipo: 'ram-sin-datos' })
  }
  if (declarados > MAX_MODULOS_RAM) {
    avisos.push({ tipo: 'ram-representacion-incompleta', modulos: declarados })
  }
  return avisos
}

/** Piezas a dibujar junto con los avisos de su representación. */
export function resolverVisor(piezas: readonly PiezaConfiguracion[]): {
  piezas: PiezaEnVisor[]
  avisos: AvisoVisor[]
} {
  return { piezas: piezasEnVisor(piezas), avisos: avisosVisor(piezas) }
}

/** Línea de la vista previa de la API que aporta los módulos de RAM. */
export interface ComponenteVistaPrevia {
  category: Categoria
  component: { id: number }
  modules?: number | null
}

/**
 * Cruza los módulos totales de la vista previa por categoría e identificador.
 * Las categorías sin el dato quedan con `null`, nunca con una cantidad supuesta.
 */
export function modulosDeVistaPrevia(
  componentes: readonly ComponenteVistaPrevia[],
): Map<string, number | null> {
  const modulos = new Map<string, number | null>()
  for (const componente of componentes) {
    modulos.set(
      `${componente.category}:${componente.component.id}`,
      modulosDeclarados(componente.modules),
    )
  }
  return modulos
}

/**
 * Aplica los módulos de la vista previa a las piezas del armador.
 *
 * Una pieza sin correspondencia en la vista previa recibe `null`: el visor
 * mostrará «sin datos suficientes» en vez de deducir módulos de la cantidad.
 */
export function piezasConModulos(
  piezas: readonly PiezaConfiguracion[],
  modulos: ReadonlyMap<string, number | null>,
): PiezaConfiguracion[] {
  return piezas.map((pieza) => ({
    ...pieza,
    modules:
      pieza.id === undefined
        ? null
        : modulos.get(`${pieza.category}:${pieza.id}`) ?? null,
  }))
}

/** Firma estable de una lista resuelta; cambia cuando cambia lo dibujado. */
export function firmaPiezas(piezas: readonly PiezaEnVisor[]): string {
  return piezas
    .map((pieza) => `${pieza.clave}:${pieza.anclaje.tipo}:${'indice' in pieza.anclaje ? pieza.anclaje.indice : 'ranura' in pieza.anclaje ? pieza.anclaje.ranura : ''}`)
    .join('|')
}
