/**
 * Presentación de los informes de compatibilidad (spec 3.4).
 *
 * La web no calcula compatibilidad: ordena, agrupa y traduce lo que responde
 * la API. Un resultado `no_verificable` se mantiene aparte de `compatible`
 * para no afirmar algo que la API no pudo verificar.
 */
import type { components } from '../api/schema'
import type { IconoNombre } from '../components/icon'
import type { Categoria } from './categories'

export type Severity = components['schemas']['Severity']
export type OverallStatus = components['schemas']['OverallStatus']
export type CompatibilityResult = components['schemas']['CompatibilityResult']
export type CompatibilityReport = components['schemas']['CompatibilityReport']
export type ComponentLineInput = components['schemas']['ComponentLineInput']

/** Pieza con lo mínimo necesario para pedir una validación. */
export interface PiezaValidable {
  id: number
  category: Categoria
  quantity: number
}

/** Pieza candidata que se evalúa junto con la configuración en curso. */
export interface CandidatoValidable {
  id: number
  category: Categoria
}

/** Veredicto de una pieza candidata dentro de un informe de la API. */
export type VeredictoCandidato =
  | 'compatible'
  | 'advertencia'
  | 'incompatible'
  | 'no_verificable'
  | 'sin_datos'

/** Gravedades de la más a la menos grave. */
export const ORDEN_SEVERIDAD: readonly Severity[] = [
  'error',
  'advertencia',
  'no_verificable',
  'informacion',
]

const RANGO_SEVERIDAD: Record<Severity, number> = {
  error: 0,
  advertencia: 1,
  no_verificable: 2,
  informacion: 3,
}

const ETIQUETA_SEVERIDAD: Record<Severity, string> = {
  error: 'Error',
  advertencia: 'Advertencia',
  no_verificable: 'No verificable',
  informacion: 'Información',
}

const ETIQUETA_ESTADO: Record<OverallStatus, string> = {
  compatible: 'Compatible',
  compatible_con_advertencias: 'Compatible con advertencias',
  incompatible: 'Incompatible',
  incompleta: 'Incompleta',
}

const CLASE_RESALTADO: Record<Severity, string> = {
  error: 'ring-2 ring-error',
  advertencia: 'ring-2 ring-warning',
  no_verificable: 'ring-2 ring-unverified',
  informacion: '',
}

const ETIQUETA_VEREDICTO: Record<VeredictoCandidato, string> = {
  compatible: 'Compatible',
  advertencia: 'Con advertencias',
  incompatible: 'No compatible',
  no_verificable: 'No verificable',
  sin_datos: 'Sin datos',
}

/** Nombre en español de una gravedad. */
export function etiquetaSeveridad(severity: Severity): string {
  return ETIQUETA_SEVERIDAD[severity]
}

/** Nombre en español del estado global que devuelve la API. */
export function etiquetaEstado(status: OverallStatus): string {
  return ETIQUETA_ESTADO[status]
}

/** Nombre en español del veredicto de una pieza candidata. */
export function etiquetaVeredicto(veredicto: VeredictoCandidato): string {
  return ETIQUETA_VEREDICTO[veredicto]
}

/** Clase de resaltado de una pieza afectada; vacía para información. */
export function claseResaltado(severity: Severity): string {
  return CLASE_RESALTADO[severity]
}

const ICONO_SEVERIDAD: Record<Severity, IconoNombre> = {
  error: 'error',
  advertencia: 'warning',
  no_verificable: 'help',
  informacion: 'info',
}

/**
 * Ícono de la gravedad del sistema de diseño.
 *
 * La gravedad nunca se comunica solo con color: ícono, etiqueta y color van
 * juntos (DESIGN, reglas de dominio).
 */
export function iconoSeveridad(severity: Severity): IconoNombre {
  return ICONO_SEVERIDAD[severity]
}

/** Grupo de resultados que comparten gravedad. */
export interface GrupoSeveridad {
  severity: Severity
  etiqueta: string
  resultados: CompatibilityResult[]
}

/**
 * Agrupa por gravedad de la más a la menos grave.
 *
 * Dentro de cada grupo los resultados se ordenan por número de regla para que
 * la lectura sea estable entre validaciones.
 */
export function agruparPorSeveridad(
  resultados: readonly CompatibilityResult[],
): GrupoSeveridad[] {
  return ORDEN_SEVERIDAD.flatMap((severity) => {
    const delGrupo = resultados
      .filter((resultado) => resultado.severity === severity)
      .sort((a, b) => a.rule - b.rule)
    return delGrupo.length === 0
      ? []
      : [{ severity, etiqueta: etiquetaSeveridad(severity), resultados: delGrupo }]
  })
}

/**
 * Peor gravedad de cada pieza involucrada en los resultados.
 *
 * `informacion` no resalta nada: una regla cumplida no es un hallazgo.
 */
export function severidadPorPieza(
  resultados: readonly CompatibilityResult[],
): Map<number, Severity> {
  const mapa = new Map<number, Severity>()
  for (const resultado of resultados) {
    if (resultado.severity === 'informacion') {
      continue
    }
    for (const pieza of resultado.components) {
      const actual = mapa.get(pieza.component_id)
      if (actual === undefined || RANGO_SEVERIDAD[resultado.severity] < RANGO_SEVERIDAD[actual]) {
        mapa.set(pieza.component_id, resultado.severity)
      }
    }
  }
  return mapa
}

/** Líneas del contrato para pedir una validación. */
export function lineasConfiguracion(
  piezas: readonly PiezaValidable[],
): ComponentLineInput[] {
  return piezas.map((pieza) => ({
    component_id: pieza.id,
    category: pieza.category,
    quantity: pieza.quantity,
  }))
}

/**
 * Configuración que resulta de elegir un candidato.
 *
 * Una pieza normal reemplaza la de su categoría; una unidad de almacenamiento
 * se suma a las que ya hay, igual que en el armador (spec 3.3).
 */
export function configuracionConCandidato(
  piezas: readonly PiezaValidable[],
  candidato: CandidatoValidable,
): ComponentLineInput[] {
  if (candidato.category === 'storage') {
    const existente = piezas.find((pieza) => pieza.id === candidato.id)
    const resultado: PiezaValidable[] = existente === undefined
      ? [...piezas, { ...candidato, quantity: 1 }]
      : piezas.map((pieza) =>
          pieza.id === candidato.id
            ? { ...pieza, quantity: Math.min(pieza.quantity + 1, 32767) }
            : pieza,
        )
    return lineasConfiguracion(resultado)
  }

  const sinCategoria = piezas.filter((pieza) => pieza.category !== candidato.category)
  return lineasConfiguracion([...sinCategoria, { ...candidato, quantity: 1 }])
}

/** Firma estable de una configuración para las claves de caché. */
export function firmaConfiguracion(piezas: readonly PiezaValidable[]): string {
  return piezas
    .map((pieza) => `${pieza.category}:${pieza.id}:${pieza.quantity}`)
    .sort()
    .join('|')
}

/**
 * Veredicto de una pieza candidata según los resultados que la mencionan.
 *
 * Un error o un dato faltante en una regla que involucra la pieza se informa
 * tal cual; el estado de otras piezas no la descarta.
 */
export function veredictoCandidato(
  reporte: CompatibilityReport,
  componentId: number,
): VeredictoCandidato {
  const propios = reporte.results.filter((resultado) =>
    resultado.components.some((pieza) => pieza.component_id === componentId),
  )
  if (propios.length === 0) {
    return 'sin_datos'
  }

  const peor = propios.reduce<Severity>(
    (actual, resultado) =>
      RANGO_SEVERIDAD[resultado.severity] < RANGO_SEVERIDAD[actual]
        ? resultado.severity
        : actual,
    'informacion',
  )

  switch (peor) {
    case 'error':
      return 'incompatible'
    case 'advertencia':
      return 'advertencia'
    case 'no_verificable':
      return 'no_verificable'
    case 'informacion':
      return 'compatible'
  }
}

/** `true` si la API no reporta error ni dato faltante para la pieza. */
export function esCompatibleCandidato(
  reporte: CompatibilityReport,
  componentId: number,
): boolean {
  const veredicto = veredictoCandidato(reporte, componentId)
  return veredicto === 'compatible' || veredicto === 'advertencia'
}
