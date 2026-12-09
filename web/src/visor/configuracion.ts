/**
 * De la configuración del armador a las piezas del visor (spec 4.3).
 *
 * Módulo sin dependencias de `three` ni del DOM: decide qué modelo usa cada
 * pieza, en qué anclaje del paquete se monta y en qué ranura va cada unidad.
 * Los datos de las piezas llegan del armador; aquí no hay nombres, precios ni
 * reglas de compatibilidad. El visor solo aplica estas colocaciones.
 */
import type { Categoria } from '../lib/categories'
import type { MedidasPieza } from './dimensiones'
import { resolverClave, type ClaveModelo } from './registro'

/** Pieza mínima que necesita el visor, tomada de la configuración en curso. */
export interface PiezaConfiguracion {
  /** Identificador de catálogo, solo para cruzar la vista previa de la API. */
  id?: number
  category: Categoria
  /** Para memoria son kits; para almacenamiento, unidades. */
  quantity: number
  model_key?: string | null
  /** Nombre comercial, solo para el detalle al tocar una pieza. */
  nombre?: string
  /**
   * Módulos totales de RAM que publica la API (kits por módulos del kit).
   * `null` o ausente significa que la fuente no declara el dato.
   */
  modules?: number | null
  /** Medidas reales del catálogo que escalan el modelo (spec 4.5). */
  medidas?: MedidasPieza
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
  /** Identificador de catálogo; permite cruzar el informe del validador. */
  componenteId?: number
  /** Nombre comercial para el detalle de compatibilidad. */
  nombre?: string
  /** Medidas reales del catálogo que escalan el modelo (spec 4.5). */
  dimensiones?: MedidasPieza
  /** La API marcó un error de compatibilidad para esta pieza. */
  resaltado?: boolean
  /** Exceso de longitud de la GPU sobre el gabinete, en mm (API). */
  excesoGpuMm?: number | null
}

/**
 * Ranuras físicas de RAM que modela la placa (A1, A2, B1, B2).
 *
 * El valor es el número de anclaje del paquete de modelos: la placa los crea de
 * izquierda a derecha con ese mismo índice (`anchor_ram_0` a `anchor_ram_3`),
 * sin invertir el orden. No se puede reordenar sin montar el módulo en otra
 * ranura, así que `nombreAnclaRam` ata cada ranura a su anclaje.
 */
export const RANURA_RAM = {
  A1: 0,
  A2: 1,
  B1: 2,
  B2: 3,
} as const

/**
 * Orden de ranuras de RAM para 1 a 4 módulos: A2, B2, A1 y B1.
 *
 * Con dos módulos se usan A2 y B2 (uno de cada canal, doble canal) y con
 * cuatro, todas.
 */
export const RANURAS_RAM = [
  RANURA_RAM.A2,
  RANURA_RAM.B2,
  RANURA_RAM.A1,
  RANURA_RAM.B1,
] as const

/** Ranuras físicas de RAM que modela la placa (A1, A2, B1, B2). */
export const MAX_MODULOS_RAM = RANURAS_RAM.length

/**
 * Nombre del anclaje del paquete para una ranura de RAM.
 *
 * El índice de anclaje es la ranura lógica: no hay desplazamiento entre ambos,
 * de modo que el módulo que el armador pone en A2 se monta en `anchor_ram_1`.
 */
export function nombreAnclaRam(ranura: number): string {
  return `anchor_ram_${ranura}`
}

/** Aviso de representación de la RAM; nunca declara compatibilidad. */
export type AvisoVisor =
  | { tipo: 'ram-sin-datos' }
  | { tipo: 'ram-representacion-incompleta'; modulos: number }

/** Conteo de unidades dibujadas de un grupo (bahías SATA o tarjetas de placa). */
export interface ConteoRepresentacion {
  total: number
  colocadas: number
}

/**
 * Texto del aviso cuando no todas las unidades de un grupo caben en el visor.
 *
 * Devuelve `null` si caben todas: el visor no avisa de una representación que
 * está completa. No afirma compatibilidad, solo cuántas se dibujan.
 */
export function avisoRepresentacion(
  etiqueta: string,
  conteo: ConteoRepresentacion,
): string | null {
  if (conteo.total <= 0 || conteo.colocadas >= conteo.total) {
    return null
  }
  return `Se dibujan ${conteo.colocadas} de ${conteo.total} ${etiqueta}. La representación está incompleta.`
}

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
      componenteId: gabinete.id,
      nombre: gabinete.nombre,
      dimensiones: gabinete.medidas,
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
          componenteId: pieza.id,
          nombre: pieza.nombre,
          dimensiones: pieza.medidas,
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
            componenteId: pieza.id,
            nombre: pieza.nombre,
            dimensiones: pieza.medidas,
          })
          tarjetas += 1
        } else {
          resultado.push({
            clave,
            categoria: 'storage',
            anclaje: { tipo: 'sata', indice: bahias },
            componenteId: pieza.id,
            nombre: pieza.nombre,
            dimensiones: pieza.medidas,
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
        componenteId: pieza.id,
        nombre: pieza.nombre,
        dimensiones: pieza.medidas,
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

/**
 * Identidad estable de una pieza dibujada.
 *
 * El anclaje forma parte de la identidad: dos módulos del mismo modelo en
 * ranuras distintas son piezas distintas para el montaje animado, y un módulo
 * que cambia de ranura no se confunde con el anterior.
 *
 * El identificador de catálogo también la forma: dos productos distintos pueden
 * resolver al mismo `model_key` y anclaje. Sin él, cambiar de producto dejaba
 * el modelo anterior colgado del anclaje y la selección apuntaba a la pieza
 * vieja; con él, la instancia se reemplaza. Los datos que no cambian la
 * identidad (medidas, resaltado, exceso) se actualizan en el sitio.
 */
export function identificadorPieza(pieza: PiezaEnVisor): string {
  return `${pieza.categoria}/${pieza.clave}/${firmaAnclaje(pieza.anclaje)}#${pieza.componenteId ?? 'sin-id'}`
}

/**
 * Firma estable de una lista resuelta; cambia cuando cambia lo dibujado.
 *
 * Además de la identidad incluye lo que altera la geometría o el resaltado
 * (medidas reales, error de compatibilidad y exceso de GPU). Así un informe
 * nuevo se aplica sobre la escena ya montada sin remontar las piezas.
 */
export function firmaPiezas(piezas: readonly PiezaEnVisor[]): string {
  return piezas
    .map((pieza) => {
      const medidas = pieza.dimensiones
      return [
        identificadorPieza(pieza),
        pieza.resaltado === true ? 'error' : 'ok',
        pieza.excesoGpuMm ?? '',
        medidas?.gpuLengthMm ?? '',
        medidas?.motherboardFormFactor ?? '',
        medidas?.radiatorMm ?? '',
      ].join('~')
    })
    .join('|')
}

/**
 * Anclaje en forma estable y completa.
 *
 * Incluye la ranura o el índice cuando existen: si la vista previa aporta los
 * módulos de RAM, cambian las ranuras y la firma cambia, así el visor vuelve a
 * montar con los módulos nuevos en lugar de quedarse con la escena anterior.
 */
function firmaAnclaje(anclaje: Anclaje): string {
  switch (anclaje.tipo) {
    case 'ram':
      return `ram/${anclaje.ranura}`
    case 'm2':
    case 'sata':
      return `${anclaje.tipo}/${anclaje.indice}`
    default:
      return anclaje.tipo
  }
}
