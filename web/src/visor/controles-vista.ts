/**
 * Controles de vista del visor (spec 4.6).
 *
 * Módulo sin dependencias de `three` ni del DOM: guarda el estado de los
 * controles, calcula el desplazamiento de la vista de despiece y decide qué
 * pieza queda visible en la vista de pieza sola. No calcula compatibilidad ni
 * consume datos de piezas: solo cambia cómo se presenta la misma escena.
 */
import type { Categoria } from '../lib/categories'

/** Modo de presentación de la escena. */
export type VistaMontaje = 'conjunto' | 'despiece' | 'pieza'

/** Interruptores de presentación que no cambian el modo. */
export type ControlVista = 'vidrio' | 'cables' | 'ventiladores' | 'rgb' | 'giroAutomatico'

/** Estado de los controles de vista. */
export interface EstadoControlesVista {
  vidrio: boolean
  cables: boolean
  ventiladores: boolean
  rgb: boolean
  giroAutomatico: boolean
  vista: VistaMontaje
}

/** Estado inicial: escena completa, sin giro automático. */
export const CONTROLES_INICIALES: EstadoControlesVista = {
  vidrio: true,
  cables: true,
  ventiladores: true,
  rgb: true,
  giroAutomatico: false,
  vista: 'conjunto',
}

/**
 * Estado inicial con el encendido de cables que fija el perfil de calidad.
 * El perfil bajo los deja apagados; el interruptor sigue disponible y los
 * construye bajo demanda al activarlo.
 */
export function controlesIniciales(cables: boolean): EstadoControlesVista {
  return { ...CONTROLES_INICIALES, cables }
}

/** Opciones del modo de vista, en el orden de la interfaz. */
export const OPCIONES_VISTA = [
  { id: 'conjunto', etiqueta: 'Conjunto' },
  { id: 'despiece', etiqueta: 'Despiece' },
  { id: 'pieza', etiqueta: 'Pieza sola' },
] as const satisfies readonly { id: VistaMontaje; etiqueta: string }[]

/** Etiquetas de los interruptores. */
export const ETIQUETAS_CONTROL: Record<ControlVista, string> = {
  vidrio: 'Panel de vidrio',
  cables: 'Cables',
  ventiladores: 'Ventiladores',
  rgb: 'RGB',
  giroAutomatico: 'Giro automático',
}

/** Cambia un interruptor sin tocar el resto del estado. */
export function alternarControl(
  estado: EstadoControlesVista,
  control: ControlVista,
): EstadoControlesVista {
  return { ...estado, [control]: !estado[control] }
}

/** Cambia el modo de vista sin tocar los interruptores. */
export function elegirVistaMontaje(
  estado: EstadoControlesVista,
  vista: VistaMontaje,
): EstadoControlesVista {
  return { ...estado, vista }
}

/** Factor de despiece: 1 en la vista de despiece, 0 en las demás. */
export function factorDespiece(vista: VistaMontaje): number {
  return vista === 'despiece' ? 1 : 0
}

/** Pieza mínima para calcular el despiece. */
export interface PiezaDespiece {
  categoria: Categoria
  anclaje: { tipo: string }
}

/**
 * Desplazamiento de una pieza en la vista de despiece, en centímetros.
 *
 * Separa las piezas del conjunto hacia el lateral del vidrio (+Z), cada una
 * según su montaje. La placa, el gabinete y la fuente quedan como referencia.
 * La unidad SATA sube desde la cubierta de la fuente, igual que su trayectoria
 * de montaje. Son posiciones de presentación, no datos de piezas.
 */
export function desplazamientoDespiece(
  pieza: PiezaDespiece,
): readonly [number, number, number] {
  if (pieza.anclaje.tipo === 'sata') {
    return [0, 6, 0]
  }
  if (pieza.anclaje.tipo === 'm2') {
    return [0, 0, 5]
  }
  switch (pieza.categoria) {
    case 'cpu':
      return [0, 0, 7]
    case 'cooler':
      return [0, 0, 12]
    case 'gpu':
      return [0, 0, 12]
    case 'memory':
      return [0, 0, 9]
    default:
      return [0, 0, 0]
  }
}

/** Pieza mínima para decidir la visibilidad aislada. */
export interface PiezaIdentificable {
  componenteId?: number
}

/**
 * Identificadores visibles en la vista de pieza sola.
 *
 * Devuelve `null` cuando no hay aislamiento: escena completa o sin pieza
 * seleccionada. Si la selección no corresponde a ninguna pieza colocada
 * tampoco aísla, para no dejar la escena vacía.
 */
export function piezasVisibles(
  estado: EstadoControlesVista,
  seleccion: number | null,
  piezas: readonly PiezaIdentificable[],
): ReadonlySet<number> | null {
  if (estado.vista !== 'pieza' || seleccion === null) {
    return null
  }
  const visibles = new Set<number>()
  for (const pieza of piezas) {
    if (pieza.componenteId === seleccion) {
      visibles.add(seleccion)
    }
  }
  return visibles.size === 0 ? null : visibles
}

/** Nombre del archivo de captura, con fecha y hora local. */
export function nombreCaptura(fecha: Date = new Date()): string {
  const dos = (valor: number): string => String(valor).padStart(2, '0')
  const dia = `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`
  const hora = `${dos(fecha.getHours())}${dos(fecha.getMinutes())}${dos(fecha.getSeconds())}`
  return `configuracion-pc-${dia}-${hora}.png`
}
