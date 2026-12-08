import { expect, test } from 'bun:test'
import { aplicarSiRevisionActual } from './guardado-configuracion'

test('edición durante guardado descarta la respuesta anterior', async () => {
  let revisionActual = 1
  let completar!: (valor: string) => void
  const respuesta = new Promise<string>((resolve) => {
    completar = resolve
  })
  const aplicados: string[] = []
  const tarea = respuesta.then((valor) =>
    aplicarSiRevisionActual(1, revisionActual, valor, (actual) => aplicados.push(actual)),
  )

  revisionActual += 1
  completar('enlace-viejo')
  await tarea

  expect(aplicados).toEqual([])
})
