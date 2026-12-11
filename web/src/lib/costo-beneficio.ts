/**
 * Presentación de costo-beneficio y comparación (spec 3.6).
 *
 * La web no calcula precios, FPS ni compatibilidad: arma la petición con las
 * piezas guardadas y presenta el informe de la API. Tampoco declara una mejor
 * configuración: el contrato no publica ese veredicto. Las sugerencias solo se
 * aplican a copias de la comparación; cada cambio se revalida contra la API.
 */
import type { components } from '../api/schema'
import { formatearPrecio } from './format'

export type ValueRequest = components['schemas']['ValueRequest']
export type ValueComparisonReport = components['schemas']['ValueComparisonReport']
export type ValueReport = components['schemas']['ValueReport']
export type ValueConfigurationInput = components['schemas']['ValueConfigurationInput']
export type GameValue = components['schemas']['GameValue']
export type Suggestion = components['schemas']['Suggestion']
export type PriceStatus = components['schemas']['PriceStatus']
export type ComponentLineInput = components['schemas']['ComponentLineInput']
export type OverallStatus = components['schemas']['OverallStatus']

/** Entrada de la vista de comparación. */
export interface ParametrosComparacion {
  configuraciones: readonly ValueConfigurationInput[]
  juegos: readonly string[]
  resolucion: string
  calidad: string
}

/** Cuerpo que recibe `POST /value/comparisons`. */
export function construirSolicitudValor({
  configuraciones,
  juegos,
  resolucion,
  calidad,
}: ParametrosComparacion): ValueRequest {
  return {
    configurations: configuraciones.map((configuracion) => ({
      label: configuracion.label ?? null,
      components: (configuracion.components ?? []).map((linea) => ({ ...linea })),
    })),
    games: juegos.map((juego) => juego.trim()).filter((juego) => juego !== ''),
    resolution: resolucion,
    quality: calidad,
  }
}

/** `true` si la fila muestra valores distintos entre configuraciones. */
export function hayDiferencia(valores: readonly unknown[]): boolean {
  const normalizados = valores.map((valor) =>
    valor === null || valor === undefined ? 'sin-dato' : String(valor),
  )
  return new Set(normalizados).size > 1
}

/** Precio por FPS estimado con su unidad; sin dato no se asume cero. */
export function formatearPrecioPorFps(valor: number | null | undefined): string {
  return typeof valor === 'number' && Number.isFinite(valor)
    ? `${formatearPrecio(valor)} / FPS`
    : 'Sin dato'
}

/** Precio por punto de rendimiento con su unidad. */
export function formatearPrecioPorPunto(valor: number | null | undefined): string {
  return typeof valor === 'number' && Number.isFinite(valor)
    ? `${formatearPrecio(valor)} / punto`
    : 'Sin dato'
}

const ETIQUETA_PRECIO: Record<PriceStatus, string> = {
  completo: 'Precios completos',
  parcial: 'Precios parciales',
  sin_precios: 'Sin precios',
}

/** Nombre en español del estado de precios publicado por la API. */
export function etiquetaEstadoPrecio(estado: PriceStatus): string {
  return ETIQUETA_PRECIO[estado]
}

/** Nombre y motivo de una pieza que aporta (o no) puntos de rendimiento. */
export interface PiezaRendimiento {
  nombre: string
  motivo: string | null
}

/**
 * Pieza de rendimiento tal como la publica la API.
 *
 * Si no tiene puntaje, usa el nombre y el motivo de `missing_performance` en
 * vez de ocultarlos tras un texto genérico.
 */
export function piezaRendimiento(
  reporte: ValueReport,
  categoria: 'cpu' | 'gpu',
): PiezaRendimiento {
  const parte = reporte.performance.find((pieza) => pieza.category === categoria)
  if (parte !== undefined) {
    return { nombre: parte.name, motivo: null }
  }
  const faltante = reporte.missing_performance.find(
    (pieza) => pieza.category === categoria,
  )
  if (faltante !== undefined) {
    return { nombre: faltante.name, motivo: faltante.reason }
  }
  return { nombre: 'Sin datos suficientes', motivo: null }
}

/**
 * Copia las piezas con la alternativa de la sugerencia.
 *
 * Sustituye únicamente la línea de la misma categoría y pieza actual, igual que
 * el backend al validar la sugerencia; conserva su cantidad.
 */
export function aplicarSugerencia(
  componentes: readonly ComponentLineInput[],
  sugerencia: Suggestion,
): ComponentLineInput[] {
  const indice = componentes.findIndex(
    (linea) =>
      linea.category === sugerencia.category &&
      linea.component_id === sugerencia.current.component_id,
  )
  if (indice === -1) {
    return [
      ...componentes.map((linea) => ({ ...linea })),
      {
        category: sugerencia.category,
        component_id: sugerencia.alternative.component_id,
        quantity: 1,
      },
    ]
  }
  return componentes.map((linea, posicion) =>
    posicion === indice
      ? { ...linea, component_id: sugerencia.alternative.component_id }
      : { ...linea },
  )
}

/** Firma estable de las piezas de la comparación, en su orden. */
export function firmaComponentes(
  configuraciones: readonly ValueConfigurationInput[],
): string {
  return configuraciones
    .map((configuracion) =>
      (configuracion.components ?? [])
        .map((linea) => `${linea.category}:${linea.component_id}:${linea.quantity}`)
        .join(','),
    )
    .join('||')
}

/** Resultado de revalidar una sugerencia aplicada. */
export type VeredictoRevalidacion =
  | { tipo: 'pendiente' }
  | { tipo: 'error' }
  | { tipo: 'confirmada'; compatibilidad: OverallStatus }

/** Datos de la consulta necesarios para decidir si la revalidación terminó. */
export interface EntradaRevalidacion {
  firmaAplicada: string
  firmaActual: string
  cargando: boolean
  error: boolean
  exitoso: boolean
  placeholder: boolean
  compatibilidad: OverallStatus | undefined
}

/**
 * Solo confirma la compatibilidad con una respuesta vigente.
 *
 * Mientras la consulta muestra datos de una petición anterior (placeholder),
 * sigue cargando o falla, no se afirma que la API haya revalidado el cambio.
 */
export function evaluarRevalidacion({
  firmaAplicada,
  firmaActual,
  cargando,
  error,
  exitoso,
  placeholder,
  compatibilidad,
}: EntradaRevalidacion): VeredictoRevalidacion {
  if (cargando) {
    return { tipo: 'pendiente' }
  }
  if (error) {
    return { tipo: 'error' }
  }
  const vigente =
    exitoso &&
    !placeholder &&
    firmaActual === firmaAplicada &&
    compatibilidad !== undefined
  return vigente ? { tipo: 'confirmada', compatibilidad } : { tipo: 'pendiente' }
}
