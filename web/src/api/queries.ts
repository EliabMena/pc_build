/**
 * Caché de datos de la web con TanStack Query (spec 3.1).
 *
 * Cada consulta tiene su clave estable para reutilizar datos entre pantallas y
 * exponer los estados de carga, vacío y error en la interfaz.
 */
import { QueryClient, keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { desenvolver } from './errors'
import {
  listarComponentes,
  obtenerComponente,
  obtenerConfiguracion,
  obtenerDashboard,
  obtenerSalud,
  type FiltrosCatalogo,
} from './server'

/** Claves de caché de la aplicación. */
export const queryKeys = {
  salud: ['salud'] as const,
  catalogo: (filtros: FiltrosCatalogo) => ['catalogo', filtros] as const,
  componente: (id: number) => ['componente', id] as const,
  configuracion: (publicId: string) => ['configuracion', publicId] as const,
  dashboard: ['dashboard'] as const,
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
