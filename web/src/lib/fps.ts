/**
 * Presentación del panel de FPS (spec 3.5).
 *
 * La web no estima FPS ni decide si hay datos: solo ordena, traduce y muestra
 * lo que responde el simulador de la API. Todo FPS viaja con su rango, su
 * confianza y la etiqueta "Estimado".
 */
import type { components } from '../api/schema'
import { nombreCategoria, type Categoria } from './categories'
import type { PiezaElegida } from './mi-configuracion'

export type SimulationReport = components['schemas']['SimulationReport']
export type GameEstimate = components['schemas']['GameEstimate']
export type FpsRange = components['schemas']['FpsRange']
export type SimulationRequest = components['schemas']['SimulationRequest']
export type Confidence = components['schemas']['Confidence']
export type Classification = components['schemas']['Classification']
export type BottleneckLabel = components['schemas']['BottleneckLabel']
export type EstimateOrigin = components['schemas']['EstimateOrigin']
export type ComponentLineInput = components['schemas']['ComponentLineInput']

/** Resoluciones que acepta la API. */
export const RESOLUCIONES = [
  { valor: '1080p', etiqueta: '1080p (Full HD)' },
  { valor: '1440p', etiqueta: '1440p (QHD)' },
  { valor: '4K', etiqueta: '4K (Ultra HD)' },
] as const

/** Calidades gráficas que acepta la API. */
export const CALIDADES = [
  { valor: 'low', etiqueta: 'Baja' },
  { valor: 'medium', etiqueta: 'Media' },
  { valor: 'high', etiqueta: 'Alta' },
  { valor: 'ultra', etiqueta: 'Ultra' },
] as const

/** Nota permanente del panel (spec 3.5). */
export const NOTA_ESTIMACION =
  'Los valores son aproximados y provienen de datasets públicos.'

const ETIQUETA_CONFIANZA: Record<Confidence, string> = {
  alta: 'Confianza alta',
  media: 'Confianza media',
  baja: 'Confianza baja',
}

const ETIQUETA_CLASIFICACION: Record<Classification, string> = {
  injugable: 'Injugable',
  jugable: 'Jugable',
  fluido: 'Fluido',
  alta_tasa_refresco: 'Alta tasa de refresco',
}

const PASO_CLASIFICACION: Record<Classification, number> = {
  injugable: 0,
  jugable: 1,
  fluido: 2,
  alta_tasa_refresco: 3,
}

const ETIQUETA_CUELLO: Record<BottleneckLabel, string> = {
  cpu: 'Limitado por CPU',
  gpu: 'Limitado por GPU',
  balanced: 'Equilibrado',
}

const ETIQUETA_ORIGEN: Record<EstimateOrigin, string> = {
  direct: 'Dato directo del dataset',
  estimated: 'Estimado desde puntajes del dataset',
  extrapolated: 'Extrapolado desde el dataset',
  insufficient: 'Sin datos suficientes',
}

const FORMATO_FPS = new Intl.NumberFormat('es', { maximumFractionDigits: 0 })

function claveJuego(nombre: string): string {
  return nombre.trim().toLowerCase()
}

/** Nombres de juego escritos con comas o saltos de línea, sin repetidos. */
export function normalizarJuegos(texto: string): string[] {
  return texto
    .split(/[,\n]/)
    .reduce<string[]>((juegos, trozo) => agregarJuego(juegos, trozo), [])
}

/** Agrega un juego si no está repetido; compara sin distinguir mayúsculas. */
export function agregarJuego(actuales: readonly string[], nombre: string): string[] {
  const limpio = nombre.trim()
  if (limpio === '') {
    return actuales.map((juego) => juego)
  }
  const clave = claveJuego(limpio)
  if (actuales.some((juego) => claveJuego(juego) === clave)) {
    return actuales.map((juego) => juego)
  }
  return [...actuales, limpio]
}

/** Resultado de dar de alta un juego desde el formulario. */
export interface AltaJuegoFps {
  juegos: string[]
  textoJuego: string
}

/** Alta del formulario: agrega el juego y limpia el campo, sin tocar piezas. */
export function aplicarAltaJuego(
  juegos: readonly string[],
  texto: string,
): AltaJuegoFps {
  return { juegos: agregarJuego(juegos, texto), textoJuego: '' }
}

/** Quita un juego por su nombre, sin distinguir mayúsculas. */
export function quitarJuego(actuales: readonly string[], nombre: string): string[] {
  const clave = claveJuego(nombre)
  return actuales.filter((juego) => claveJuego(juego) !== clave)
}

/** Número de FPS redondeado para la interfaz. */
export function formatearFps(valor: number): string {
  return Number.isFinite(valor) ? FORMATO_FPS.format(valor) : 'Sin dato'
}

/** Todo FPS se muestra como rango; el valor central nunca sale solo. */
export function textoRangoFps(fps: FpsRange): string {
  return `${formatearFps(fps.min)}–${formatearFps(fps.max)} FPS`
}

/** Confianza publicada por la API. */
export function etiquetaConfianza(confianza: Confidence): string {
  return ETIQUETA_CONFIANZA[confianza]
}

/** Clasificación orientativa publicada por la API. */
export function etiquetaClasificacion(clasificacion: Classification): string {
  return ETIQUETA_CLASIFICACION[clasificacion]
}

/** Posición de la clasificación en la barra, en el orden del spec 2.7. */
export function pasoClasificacion(clasificacion: Classification): number {
  return PASO_CLASIFICACION[clasificacion]
}

/** Cuello de botella publicado por la API. */
export function etiquetaCuello(cuello: BottleneckLabel): string {
  return ETIQUETA_CUELLO[cuello]
}

/** Origen del dato según la prioridad del spec 2.6. */
export function etiquetaOrigen(origen: EstimateOrigin): string {
  return ETIQUETA_ORIGEN[origen]
}

/** Siguiente paso del panel según lo que falte para poder estimar. */
export type PasoPanelFps = 'completar-piezas' | 'agregar-juego' | 'ver-resultados'

/**
 * Orden de la pantalla: primero CPU y GPU, después un juego y al final los
 * resultados. La pantalla usa este paso para dejar una sola acción principal.
 */
export function pasoPanelFps(
  faltantes: readonly Categoria[],
  juegos: readonly string[],
): PasoPanelFps {
  if (faltantes.length > 0) {
    return 'completar-piezas'
  }
  return juegos.length === 0 ? 'agregar-juego' : 'ver-resultados'
}

/** Nombres en español de las piezas faltantes, unidos para leerlos en una frase. */
export function textoPiezasFaltantes(faltantes: readonly Categoria[]): string {
  const nombres = faltantes.map((categoria) => nombreCategoria(categoria))
  if (nombres.length <= 1) {
    return nombres[0] ?? ''
  }
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

/** Líneas de configuración que recibe el simulador; solo CPU y GPU influyen. */
export function lineasSimulacion(piezas: readonly PiezaElegida[]): ComponentLineInput[] {
  return piezas.map((pieza) => ({
    component_id: pieza.id,
    category: pieza.category,
    quantity: pieza.quantity,
  }))
}

/** Cuerpo del simulador; los juegos se envían aunque falten piezas. */
export function solicitudSimulacion(
  piezas: readonly PiezaElegida[],
  juegos: readonly string[],
  resolucion: string,
  calidad: string,
): SimulationRequest {
  return {
    components: lineasSimulacion(piezas),
    games: [...juegos],
    resolution: resolucion,
    quality: calidad,
  }
}
