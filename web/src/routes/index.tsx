import { createFileRoute } from '@tanstack/react-router'
import { APP_NAME } from '../config'

export const Route = createFileRoute('/')({ component: Inicio })

function Inicio() {
  return (
    <main>
      <h1>{APP_NAME}</h1>
      <p>Base del repositorio. La aplicación completa llega en el spec 3.1.</p>
    </main>
  )
}
