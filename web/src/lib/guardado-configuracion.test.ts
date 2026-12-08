import { expect, test } from 'bun:test'
import { aplicarErrorSiRevisionActual, aplicarSiRevisionActual } from './guardado-configuracion'

test('edición durante guardado descarta la respuesta anterior', async () => {
  let revisionActual = 1
  let completar!: (valor: string) => void
  const respuesta = new Promise<string>((resolve) => {
    completar = resolve
  })
  let estadoCopia: 'copiado' | null = null
  const tarea = respuesta.then((valor) =>
    aplicarSiRevisionActual(1, revisionActual, valor, () => { estadoCopia = 'copiado' }),
  )

  revisionActual += 1
  completar('enlace-viejo')
  await tarea

  expect(estadoCopia).toBeNull()
})

test('error de guardado tardío no se aplica al borrador nuevo', async () => {
  let revisionActual = 4
  let rechazar!: (error: Error) => void
  const respuesta = new Promise<never>((_resolve, reject) => {
    rechazar = reject
  })
  let errorVisible = false
  const tarea = respuesta.catch(() =>
    aplicarErrorSiRevisionActual(4, revisionActual, () => { errorVisible = true }),
  )

  revisionActual += 1
  rechazar(new Error('fallo anterior'))
  await tarea

  expect(errorVisible).toBe(false)
})
