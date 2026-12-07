import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { createApiClient } from '../api/client'
import { APP_NAME } from '../config'
import { isApiConnected } from '../health'

const fetchHealth = createServerFn({ method: 'GET' }).handler(async () => {
  const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:8080'
  try {
    const api = createApiClient(apiUrl)
    const { data, error } = await api.GET('/health')
    return { connected: !error && isApiConnected(data) }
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
