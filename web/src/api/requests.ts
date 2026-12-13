/**
 * Peticiones a la API y normalización de fallos (spec 3.1).
 *
 * Cada consulta pasa completa por `ejecutar`: construir el cliente también
 * puede fallar (`API_URL` ausente o inválida), así que ocurre dentro del mismo
 * `try`. Ningún error técnico llega a la interfaz: se traduce a un mensaje en
 * español con forma `ResultadoApi`.
 */
import { createApiClient, type ApiClient } from './client'
import { resolveApiBaseUrl } from './config'
import { mensajeDeConexion, type ResultadoApi } from './errors'
import type { components } from './schema'

type Health = components['schemas']['Health']
type ComponentPage = components['schemas']['ComponentPage']
type ComponentDetail = components['schemas']['ComponentDetail']
type Configuration = components['schemas']['Configuration']
type ConfigurationPreview = components['schemas']['ConfigurationPreview']
type CompatibilityReport = components['schemas']['CompatibilityReport']
type ConfigurationReport = components['schemas']['ConfigurationReport']
type DashboardReport = components['schemas']['DashboardReport']
type ReportRequest = components['schemas']['ReportRequest']
type SimulationRequest = components['schemas']['SimulationRequest']
type SimulationReport = components['schemas']['SimulationReport']
type ValueRequest = components['schemas']['ValueRequest']
type ValueComparisonReport = components['schemas']['ValueComparisonReport']
type Category = components['schemas']['Category']

/** Filtros aceptados por el listado del catálogo. */
export interface FiltrosCatalogo {
  category: Category
  q?: string
  brand?: string
  socket?: string
  memory_type?: string
  min_price?: number
  max_price?: number
  sort?: 'name' | 'price'
  order?: 'asc' | 'desc'
  page?: number
  page_size?: number
}

interface RespuestaApi<T> {
  data?: T
  error?: unknown
  response: Response
}

function esCuerpoDeError(valor: unknown): valor is { code: string; message: string } {
  return (
    typeof valor === 'object' &&
    valor !== null &&
    typeof (valor as Record<string, unknown>)['message'] === 'string'
  )
}

function esSalud(valor: unknown): valor is Health {
  return (
    typeof valor === 'object' &&
    valor !== null &&
    typeof (valor as Record<string, unknown>)['status'] === 'string' &&
    typeof (valor as Record<string, unknown>)['database'] === 'string'
  )
}

/** Cliente de la API según `API_URL`. Puede lanzar si la variable no sirve. */
function clienteApi(): ApiClient {
  return createApiClient(resolveApiBaseUrl())
}

/**
 * Ejecuta una petición y normaliza respuesta o fallo.
 *
 * La función recibe el cliente ya construido para que la creación, la
 * validación de `API_URL` y la petición compartan el mismo manejo de errores.
 */
async function ejecutar<T>(
  pedir: (cliente: ApiClient) => Promise<RespuestaApi<T>>,
): Promise<ResultadoApi<T>> {
  try {
    const { data, error, response } = await pedir(clienteApi())
    if (data !== undefined) {
      return { ok: true, data }
    }
    if (esCuerpoDeError(error)) {
      return { ok: false, message: error.message }
    }
    return {
      ok: false,
      message: `La API no pudo completar la solicitud (${response.status}). Inténtalo de nuevo.`,
    }
  } catch (fallo) {
    return { ok: false, message: mensajeDeConexion(fallo) }
  }
}

/** Estado del servicio y de la base de datos. */
export async function consultarSalud(): Promise<ResultadoApi<Health>> {
  return ejecutar(async (cliente) => {
    const resultado = await cliente.GET('/health')
    // La API responde 503 con el mismo cuerpo cuando la base no está disponible.
    if (resultado.data === undefined && esSalud(resultado.error)) {
      return { ...resultado, data: resultado.error }
    }
    return resultado
  })
}

/** Listado paginado de piezas del catálogo. */
export function consultarCatalogo(entrada: FiltrosCatalogo): Promise<ResultadoApi<ComponentPage>> {
  return ejecutar((cliente) =>
    cliente.GET('/components', {
      params: {
        query: {
          category: entrada.category,
          q: entrada.q,
          brand: entrada.brand,
          socket: entrada.socket,
          memory_type: entrada.memory_type,
          min_price: entrada.min_price,
          max_price: entrada.max_price,
          sort: entrada.sort,
          order: entrada.order,
          page: entrada.page,
          page_size: entrada.page_size,
        },
      },
    }),
  )
}

/** Detalle de una pieza, con sus especificaciones y datos faltantes. */
export function consultarComponente(id: number): Promise<ResultadoApi<ComponentDetail>> {
  return ejecutar((cliente) =>
    cliente.GET('/components/{id}', { params: { path: { id } } }),
  )
}

/** Configuración guardada a partir de su enlace público. */
export function consultarConfiguracion(
  publicId: string,
): Promise<ResultadoApi<Configuration>> {
  return ejecutar((cliente) =>
    cliente.GET('/configurations/{public_id}', {
      params: { path: { public_id: publicId } },
    }),
  )
}

/** Guarda una configuración y devuelve su enlace público. */
export function crearConfiguracion(
  components: components['schemas']['ComponentLineInput'][],
): Promise<ResultadoApi<Configuration>> {
  return ejecutar((cliente) =>
    cliente.POST('/configurations', { body: { components } }),
  )
}

/** Previsualiza piezas y resumen consultando la API, sin guardar. */
export function previsualizarConfiguracion(
  components: components['schemas']['ComponentLineInput'][],
): Promise<ResultadoApi<ConfigurationPreview>> {
  return ejecutar((cliente) =>
    cliente.POST('/configurations/preview', { body: { components } }),
  )
}

/** Valida la compatibilidad de la configuración con el validador de la API. */
export function verificarCompatibilidad(
  components: components['schemas']['ComponentLineInput'][],
): Promise<ResultadoApi<CompatibilityReport>> {
  return ejecutar((cliente) =>
    cliente.POST('/compatibility', { body: { components } }),
  )
}

/** Compatibilidad de una configuración guardada, por su enlace público. */
export function consultarCompatibilidadGuardada(
  publicId: string,
): Promise<ResultadoApi<CompatibilityReport>> {
  return ejecutar((cliente) =>
    cliente.GET('/configurations/{public_id}/compatibility', {
      params: { path: { public_id: publicId } },
    }),
  )
}

/** Dashboard agregado y anónimo de uso. */
export function consultarDashboard(): Promise<ResultadoApi<DashboardReport>> {
  return ejecutar((cliente) => cliente.GET('/dashboard'))
}

/** Reporte exportable de una configuración guardada (spec 2.9). */
export function solicitarReporteConfiguracion(
  solicitud: ReportRequest,
): Promise<ResultadoApi<ConfigurationReport>> {
  return ejecutar((cliente) =>
    cliente.POST('/reports/configurations', { body: solicitud }),
  )
}

/** Catálogo de nombres originales; su presencia no garantiza estimaciones. */
export function consultarJuegosFps(): Promise<ResultadoApi<components['schemas']['GameList']>> {
  return ejecutar((cliente) => cliente.GET('/fps/games'))
}

/** Estima los FPS de una configuración por juego con el simulador de la API. */
export function simularFps(
  solicitud: SimulationRequest,
): Promise<ResultadoApi<SimulationReport>> {
  return ejecutar((cliente) => cliente.POST('/fps/simulations', { body: solicitud }))
}

/** Compara hasta tres configuraciones por costo-beneficio con la API. */
export function compararValor(
  solicitud: ValueRequest,
): Promise<ResultadoApi<ValueComparisonReport>> {
  return ejecutar((cliente) => cliente.POST('/value/comparisons', { body: solicitud }))
}
