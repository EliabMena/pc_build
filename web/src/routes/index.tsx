import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { createApiClient } from '../api/client'
import { resolveApiBaseUrl } from '../api/config'
import { APP_NAME } from '../config'

const fetchHealth = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const { data, error } = await createApiClient(resolveApiBaseUrl()).GET('/health')
    return { connected: error === undefined && data?.status === 'ok' && data.database === 'ok' }
  } catch {
    return { connected: false }
  }
})

export const Route = createFileRoute('/')({
  loader: () => fetchHealth(),
  component: Inicio,
})

function Inicio() {
  const { connected } = Route.useLoaderData()

  return (
    <main>
      <h1>{APP_NAME}</h1>
      <p>{connected ? 'API conectada' : 'API sin conexión'}</p>
      <p>Entorno local del spec 0.2. La aplicación completa llega en el spec 3.1.</p>
    </main>
  )
}
