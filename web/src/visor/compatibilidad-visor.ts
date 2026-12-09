/**
 * Compatibilidad aplicada al visor (spec 4.5).
 *
 * El visor no evalúa reglas: recibe el informe del validador (API) y solo
 * traduce sus resultados a dos señales visuales: piezas con error para
 * resaltarlas y exceso de longitud de la GPU para mostrarla sobresalir.
 * Las medidas vienen de `measurements`; no se recalculan aquí.
 */
import type {
  CompatibilityReport,
  CompatibilityResult,
  Severity,
} from '../lib/compatibilidad'
import type { PiezaEnVisor } from './configuracion'

const RANGO_SEVERIDAD: Record<Severity, number> = {
  error: 0,
  advertencia: 1,
  no_verificable: 2,
  informacion: 3,
}

/**
 * Resultados del validador por pieza, sin las reglas cumplidas.
 *
 * `informacion` no es un hallazgo y no se muestra al tocar una pieza. Cada
 * pieza aparece una vez por resultado aunque el validador la mencione en varias
 * comprobaciones.
 */
export function resultadosPorPieza(
  informe: CompatibilityReport | null | undefined,
): Map<number, CompatibilityResult[]> {
  const mapa = new Map<number, CompatibilityResult[]>()
  if (informe === null || informe === undefined) return mapa
  for (const resultado of informe.results) {
    if (resultado.severity === 'informacion') continue
    for (const componente of resultado.components) {
      const actuales = mapa.get(componente.component_id)
      if (actuales === undefined) {
        mapa.set(componente.component_id, [resultado])
      } else if (!actuales.includes(resultado)) {
        actuales.push(resultado)
      }
    }
  }
  return mapa
}

/** Identificadores de piezas que la API marcó con al menos un error. */
export function piezasConError(
  informe: CompatibilityReport | null | undefined,
): Set<number> {
  const ids = new Set<number>()
  if (informe === null || informe === undefined) return ids
  for (const resultado of informe.results) {
    if (resultado.severity !== 'error') continue
    for (const componente of resultado.components) {
      ids.add(componente.component_id)
    }
  }
  return ids
}

/**
 * Exceso de la GPU sobre el máximo del gabinete, en milímetros.
 *
 * Sale de la holgura que calcula el validador: negativa significa que la GPU
 * sobresale. Un valor positivo, cero o ausente no produce exceso.
 */
export function excesoGpuMm(
  informe: CompatibilityReport | null | undefined,
): number | null {
  const holgura = informe?.measurements?.gpu_clearance_mm
  if (typeof holgura !== 'number' || !Number.isFinite(holgura) || holgura >= 0) {
    return null
  }
  return Math.abs(holgura)
}

/** Texto del exceso de GPU, o `null` si no hay exceso que mostrar. */
export function textoExcesoGpu(excesoMm: number | null): string | null {
  if (excesoMm === null || !Number.isFinite(excesoMm) || excesoMm <= 0) {
    return null
  }
  return `La GPU sobresale ${Math.round(excesoMm)} mm del gabinete.`
}

/**
 * Marca las piezas que el informe señala con error y asigna el exceso de GPU.
 * No cambia la identidad del montaje; solo añade datos de presentación.
 */
export function aplicarCompatibilidad(
  piezas: readonly PiezaEnVisor[],
  informe: CompatibilityReport | null | undefined,
): PiezaEnVisor[] {
  const errores = piezasConError(informe)
  const exceso = excesoGpuMm(informe)
  return piezas.map((pieza) => ({
    ...pieza,
    resaltado:
      pieza.componenteId !== undefined && errores.has(pieza.componenteId),
    excesoGpuMm: pieza.categoria === 'gpu' ? exceso : null,
  }))
}

/** Resultados que explican una pieza, de la gravedad más alta a la más baja. */
export function explicacionesPieza(
  informe: CompatibilityReport | null | undefined,
  componenteId: number | undefined,
): CompatibilityResult[] {
  if (componenteId === undefined) return []
  const resultados = resultadosPorPieza(informe).get(componenteId) ?? []
  return [...resultados].sort(
    (a, b) =>
      RANGO_SEVERIDAD[a.severity] - RANGO_SEVERIDAD[b.severity] ||
      a.rule - b.rule,
  )
}
