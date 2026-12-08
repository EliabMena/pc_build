/**
 * Funciones de servidor que consultan la API (spec 3.1).
 *
 * La web nunca habla directo con PostgreSQL ni calcula compatibilidad, consumo
 * o FPS: estas funciones solo transportan lo que responde la API y convierten
 * los fallos en mensajes en español. La URL vive en el servidor (`API_URL`),
 * así el navegador no necesita conocerla.
 */
import { createServerFn } from '@tanstack/react-start'
import { mensajeDeConexion, type ResultadoApi } from './errors'
import type { components } from './schema'

type Health = components['schemas']['Health']
type ComponentPage = components['schemas']['ComponentPage']
type Configuration = components['schemas']['Configuration']
type DashboardReport = components['schemas']['DashboardReport']
type Category = components['schemas']['Category']

/** Filtros aceptados por el listado del catálogo. */
export interface FiltrosCatalogo {
  category: Category
  q?: string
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

async function clienteApi() {
  const [{ createApiClient }, { resolveApiBaseUrl }] = await Promise.all([
    import('./client'),
    import('./config'),
  ])
  return createApiClient(resolveApiBaseUrl())
}

/** Ejecuta una petición y normaliza la respuesta o el fallo. */
async function ejecutar<T>(pedir: () => Promise<RespuestaApi<T>>): Promise<ResultadoApi<T>> {
  try {
    const { data, error, response } = await pedir()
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
export const obtenerSalud = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ResultadoApi<Health>> => {
    try {
      const cliente = await clienteApi()
      const { data, error, response } = await cliente.GET('/health')
      if (data !== undefined) {
        return { ok: true, data }
      }
      // La API responde 503 con el mismo cuerpo cuando la base no está disponible.
      if (esSalud(error)) {
        return { ok: true, data: error }
      }
      if (esCuerpoDeError(error)) {
        return { ok: false, message: error.message }
      }
      return {
        ok: false,
        message: `La API no respondió como se esperaba (${response.status}). Inténtalo de nuevo.`,
      }
    } catch (fallo) {
      return { ok: false, message: mensajeDeConexion(fallo) }
    }
  },
)

/** Listado paginado de piezas del catálogo. */
export const listarComponentes = createServerFn({ method: 'GET' })
  .validator((entrada: FiltrosCatalogo) => entrada)
  .handler(async ({ data }): Promise<ResultadoApi<ComponentPage>> => {
    const cliente = await clienteApi()
    return ejecutar(() =>
      cliente.GET('/components', {
        params: {
          query: {
            category: data.category,
            q: data.q,
            page: data.page,
            page_size: data.page_size,
          },
        },
      }),
    )
  })

/** Configuración guardada a partir de su enlace público. */
export const obtenerConfiguracion = createServerFn({ method: 'GET' })
  .validator((entrada: { publicId: string }) => entrada)
  .handler(async ({ data }): Promise<ResultadoApi<Configuration>> => {
    const cliente = await clienteApi()
    return ejecutar(() =>
      cliente.GET('/configurations/{public_id}', {
        params: { path: { public_id: data.publicId } },
      }),
    )
  })

/** Dashboard agregado y anónimo de uso. */
export const obtenerDashboard = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ResultadoApi<DashboardReport>> => {
    const cliente = await clienteApi()
    return ejecutar(() => cliente.GET('/dashboard'))
  },
)
