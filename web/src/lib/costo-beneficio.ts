/**
 * Presentación de costo-beneficio y comparación (spec 3.6).
 *
 * La web no calcula precios, FPS ni compatibilidad: arma la petición con las
 * piezas guardadas y presenta el informe de la API. Las sugerencias solo se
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

/**
 * Índices con el menor valor finito.
 *
 * Sirve para marcar la mejor relación precio/FPS o precio/punto. Con un solo
 * valor no hay comparación y con valores ausentes no se inventa un ganador.
 */
export function mejoresIndices(valores: readonly (number | null | undefined)[]): number[] {
  const finitos = valores.flatMap((valor, indice) =>
    typeof valor === 'number' && Number.isFinite(valor) ? [{ valor, indice }] : [],
  )
  if (finitos.length < 2) {
    return []
  }
  const minimo = Math.min(...finitos.map((entrada) => entrada.valor))
  const maximo = Math.max(...finitos.map((entrada) => entrada.valor))
  if (Math.abs(maximo - minimo) < 1e-9) {
    return []
  }
  return finitos
    .filter((entrada) => Math.abs(entrada.valor - minimo) < 1e-9)
    .map((entrada) => entrada.indice)
}

/**
 * Índices con el menor precio por FPS, solo si la comparación es válida.
 *
 * `Mejor` no se marca con precios parciales, valores ausentes ni una sola
 * configuración: la API no determinó una base comparable y la web no la
 * inventa.
 */
export function mejoresPrecioPorFps(
  reportes: readonly ValueReport[],
  indiceJuego: number,
): number[] {
  if (reportes.length < 2) {
    return []
  }
  if (reportes.some((reporte) => reporte.price_status !== 'completo')) {
    return []
  }
  const precios = reportes.map((reporte) => reporte.games[indiceJuego]?.price_per_fps)
  if (
    precios.some(
      (precio) => typeof precio !== 'number' || !Number.isFinite(precio),
    )
  ) {
    return []
  }
  return mejoresIndices(precios)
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

function basePuntos(reporte: ValueReport): string {
  return reporte.performance
    .map((pieza) => pieza.category)
    .sort()
    .join('+')
}

/**
 * Motivo por el que el precio por punto no es comparable entre configuraciones.
 *
 * La relación usa como denominador las piezas con puntaje. Si una configuración
 * incluye CPU y GPU y otra solo una, marcar «Mejor» compararía bases distintas.
 */
export function motivoNoComparablePunto(
  reportes: readonly ValueReport[],
): string | null {
  if (reportes.length < 2) {
    return null
  }
  const bases = new Set(reportes.map(basePuntos))
  if (bases.size > 1) {
    return 'No se marca «Mejor» en precio por punto: las configuraciones no cubren las mismas piezas con puntaje de rendimiento.'
  }
  if (reportes.some((reporte) => reporte.price_per_point == null)) {
    return 'No se marca «Mejor» en precio por punto: falta esa relación en al menos una configuración.'
  }
  return null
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
