/**
 * Funciones de servidor que consultan la API (spec 3.1).
 *
 * La web nunca habla directo con PostgreSQL ni calcula compatibilidad, consumo
 * o FPS: estas funciones solo transportan lo que responde la API. Las
 * peticiones y la traducción de fallos viven en `requests.ts`, donde construir
 * el cliente también queda cubierto por el mismo manejo de errores.
 */
import { createServerFn } from '@tanstack/react-start'
import type { ResultadoApi } from './errors'
import {
  compararValor as compararValorApi,
  consultarCatalogo,
  consultarCompatibilidadGuardada,
  consultarComponente,
  consultarConfiguracion,
  consultarDashboard,
  consultarJuegosFps,
  consultarSalud,
  crearConfiguracion,
  previsualizarConfiguracion,
  simularFps as simularFpsApi,
  solicitarReporteConfiguracion,
  verificarCompatibilidad as verificarCompatibilidadApi,
  type FiltrosCatalogo,
} from './requests'
import type { components } from './schema'

type Health = components['schemas']['Health']
type ComponentPage = components['schemas']['ComponentPage']
type ComponentDetail = components['schemas']['ComponentDetail']
type Configuration = components['schemas']['Configuration']
type ConfigurationPreview = components['schemas']['ConfigurationPreview']
type CompatibilityReport = components['schemas']['CompatibilityReport']
type DashboardReport = components['schemas']['DashboardReport']
type ReportRequest = components['schemas']['ReportRequest']
type ConfigurationReport = components['schemas']['ConfigurationReport']
type SimulationRequest = components['schemas']['SimulationRequest']
type SimulationReport = components['schemas']['SimulationReport']
type ValueRequest = components['schemas']['ValueRequest']
type ValueComparisonReport = components['schemas']['ValueComparisonReport']

export type { FiltrosCatalogo }

/** Estado del servicio y de la base de datos. */
export const obtenerSalud = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ResultadoApi<Health>> => consultarSalud(),
)

/** Listado paginado de piezas del catálogo. */
export const listarComponentes = createServerFn({ method: 'GET' })
  .validator((entrada: FiltrosCatalogo) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<ComponentPage>> => consultarCatalogo(data),
  )

/** Detalle de una pieza del catálogo. */
export const obtenerComponente = createServerFn({ method: 'GET' })
  .validator((entrada: { id: number }) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<ComponentDetail>> =>
      consultarComponente(data.id),
  )

/** Configuración guardada a partir de su enlace público. */
export const obtenerConfiguracion = createServerFn({ method: 'GET' })
  .validator((entrada: { publicId: string }) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<Configuration>> =>
      consultarConfiguracion(data.publicId),
  )

/** Guarda la configuración en curso y devuelve su enlace público. */
export const guardarConfiguracion = createServerFn({ method: 'POST' })
  .validator((entrada: components['schemas']['ComponentLineInput'][]) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<Configuration>> => crearConfiguracion(data),
  )

/** Previsualiza precio y consumo con datos calculados por la API. */
export const obtenerVistaPreviaConfiguracion = createServerFn({ method: 'POST' })
  .validator((entrada: components['schemas']['ComponentLineInput'][]) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<ConfigurationPreview>> =>
      previsualizarConfiguracion(data),
  )

/** Valida la compatibilidad de las piezas con el validador de la API. */
export const verificarCompatibilidad = createServerFn({ method: 'POST' })
  .validator((entrada: components['schemas']['ComponentLineInput'][]) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<CompatibilityReport>> =>
      verificarCompatibilidadApi(data),
  )

/** Compatibilidad de una configuración guardada, por su enlace público. */
export const obtenerCompatibilidadGuardada = createServerFn({ method: 'GET' })
  .validator((entrada: { publicId: string }) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<CompatibilityReport>> =>
      consultarCompatibilidadGuardada(data.publicId),
  )

/** Dashboard agregado y anónimo de uso. */
export const obtenerDashboard = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ResultadoApi<DashboardReport>> => consultarDashboard(),
)

/** Reporte exportable de una configuración guardada (spec 3.7). */
export const generarReporteConfiguracion = createServerFn({ method: 'POST' })
  .validator((entrada: ReportRequest) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<ConfigurationReport>> =>
      solicitarReporteConfiguracion(data),
  )

/** Lista los juegos del catálogo de la API. */
export const obtenerJuegosFps = createServerFn({ method: 'GET' }).handler(
  async () => consultarJuegosFps(),
)

/** Estima los FPS por juego con el simulador de la API (spec 2.7). */
export const simularFps = createServerFn({ method: 'POST' })
  .validator((entrada: SimulationRequest) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<SimulationReport>> => simularFpsApi(data),
  )

/** Compara configuraciones por costo-beneficio (spec 2.8). */
export const compararValor = createServerFn({ method: 'POST' })
  .validator((entrada: ValueRequest) => entrada)
  .handler(
    async ({ data }): Promise<ResultadoApi<ValueComparisonReport>> => compararValorApi(data),
  )
