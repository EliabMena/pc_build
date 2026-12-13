/**
 * Caché de datos de la web con TanStack Query (spec 3.1).
 *
 * Cada consulta tiene su clave estable para reutilizar datos entre pantallas y
 * exponer los estados de carga, vacío y error en la interfaz.
 */
import { QueryClient, keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { desenvolver } from './errors'
import {
  compararValor,
  listarComponentes,
  obtenerComponente,
  obtenerCompatibilidadGuardada,
  obtenerConfiguracion,
  obtenerDashboard,
  obtenerJuegosFps,
  obtenerSalud,
  generarReporteConfiguracion,
  simularFps,
  verificarCompatibilidad,
  type FiltrosCatalogo,
} from './server'
import {
  configuracionConCandidato,
  firmaConfiguracion,
  type CandidatoValidable,
  type PiezaValidable,
} from '../lib/compatibilidad'
import type { components } from './schema'

type CompatibilityReport = components['schemas']['CompatibilityReport']
type SimulationRequest = components['schemas']['SimulationRequest']
type ValueRequest = components['schemas']['ValueRequest']
type ReportRequest = components['schemas']['ReportRequest']

/** Claves de caché de la aplicación. */
export const queryKeys = {
  salud: ['salud'] as const,
  catalogo: (filtros: FiltrosCatalogo) => ['catalogo', filtros] as const,
  componente: (id: number) => ['componente', id] as const,
  configuracion: (publicId: string) => ['configuracion', publicId] as const,
  compatibilidadGuardada: (publicId: string) =>
    ['configuracion-compatibilidad', publicId] as const,
  fps: (solicitud: SimulationRequest) => ['fps-simulacion', solicitud] as const,
  juegosFps: ['fps-juegos'] as const,
  valor: (solicitud: ValueRequest) => ['valor-comparacion', solicitud] as const,
  dashboard: ['dashboard'] as const,
  reporte: (solicitud: ReportRequest) => ['reporte-configuracion', solicitud] as const,
}

/** Cliente de caché con valores prudentes para datos de catálogo. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
}

/** Estado de la API y de la base de datos. */
export function useSalud() {
  return useQuery({
    queryKey: queryKeys.salud,
    queryFn: async () => desenvolver(await obtenerSalud()),
  })
}

/** Página del catálogo para los filtros indicados. */
export function useCatalogo(filtros: FiltrosCatalogo) {
  return useQuery({
    queryKey: queryKeys.catalogo(filtros),
    queryFn: async () => desenvolver(await listarComponentes({ data: filtros })),
    // Mantiene la página anterior mientras llega la nueva: filtrar no bloquea.
    placeholderData: keepPreviousData,
  })
}

/** Detalle de una pieza; solo consulta cuando hay ficha abierta. */
export function useComponente(id: number | undefined) {
  return useQuery({
    queryKey: queryKeys.componente(id ?? 0),
    queryFn: async () => desenvolver(await obtenerComponente({ data: { id: id ?? 0 } })),
    enabled: id !== undefined,
  })
}

/** Configuración compartida por su enlace público. */
export function useConfiguracion(publicId: string) {
  return useQuery({
    queryKey: queryKeys.configuracion(publicId),
    queryFn: async () => desenvolver(await obtenerConfiguracion({ data: { publicId } })),
    enabled: publicId !== '',
  })
}

/** Compatibilidad de una configuración guardada, calculada por la API. */
export function useCompatibilidadGuardada(publicId: string) {
  return useQuery({
    queryKey: queryKeys.compatibilidadGuardada(publicId),
    queryFn: async () =>
      desenvolver(await obtenerCompatibilidadGuardada({ data: { publicId } })),
    enabled: publicId !== '',
  })
}

/** Varias configuraciones a la vez, para la vista de comparación. */
export function useConfiguraciones(publicIds: readonly string[]) {
  return useQueries({
    queries: publicIds.map((publicId) => ({
      queryKey: queryKeys.configuracion(publicId),
      queryFn: async () => desenvolver(await obtenerConfiguracion({ data: { publicId } })),
    })),
  })
}

/** Dashboard agregado de uso. */
export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: async () => desenvolver(await obtenerDashboard()),
  })
}

/**
 * Reporte exportable de una configuración guardada (spec 3.7).
 *
 * La petición incluye el enlace público, los juegos, la resolución y la
 * calidad; el documento completo sale de la API. Sin configuración o sin
 * juegos no se pide nada, porque la API los exige.
 */
export function useReporteConfiguracion(solicitud: ReportRequest, habilitado: boolean) {
  return useQuery({
    queryKey: queryKeys.reporte(solicitud),
    queryFn: async () => desenvolver(await generarReporteConfiguracion({ data: solicitud })),
    enabled: habilitado,
  })
}

/**
 * Estimación de FPS por juego (spec 3.5).
 *
 * La consulta se hace con la configuración, los juegos, la resolución y la
 * calidad tal como están; el rango y la confianza salen de la API. Sin juegos
 * no se pide nada.
 */
export function useSimulacionFps(solicitud: SimulationRequest, habilitado: boolean) {
  return useQuery({
    queryKey: queryKeys.fps(solicitud),
    queryFn: async () => desenvolver(await simularFps({ data: solicitud })),
    enabled: habilitado,
  })
}

export function useJuegosFps() {
  return useQuery({
    queryKey: queryKeys.juegosFps,
    queryFn: async () => desenvolver(await obtenerJuegosFps()),
  })
}

/**
 * Comparación de costo-beneficio de hasta tres configuraciones (spec 3.6).
 *
 * La petición incluye las piezas, los juegos, la resolución y la calidad; el
 * precio por FPS, las sugerencias y la compatibilidad salen de la API. Sin
 * juegos no se pide nada porque la API los exige.
 */
export function useComparacionValor(solicitud: ValueRequest, habilitado: boolean) {
  return useQuery({
    queryKey: queryKeys.valor(solicitud),
    queryFn: async () => desenvolver(await compararValor({ data: solicitud })),
    enabled: habilitado,
    placeholderData: keepPreviousData,
  })
}

/**
 * Valida cada candidato junto con la configuración en curso (spec 3.4).
 *
 * La decisión sale del informe de la API; la web solo compara qué reglas
 * mencionan al candidato. Sin configuración o con el filtro apagado no pide
 * nada.
 */
export function useCompatibilidadCandidatos(
  config: readonly PiezaValidable[],
  candidatos: readonly CandidatoValidable[],
  habilitado: boolean,
) {
  const firma = firmaConfiguracion(config)
  return useQueries({
    queries:
      habilitado && config.length > 0
        ? candidatos.map((candidato) => ({
            queryKey: [
              'compatibilidad-candidato',
              firma,
              candidato.category,
              candidato.id,
            ] as const,
            queryFn: async (): Promise<CompatibilityReport> =>
              desenvolver(
                await verificarCompatibilidad({
                  data: configuracionConCandidato(config, candidato),
                }),
              ),
            staleTime: 60_000,
          }))
        : [],
  })
}
