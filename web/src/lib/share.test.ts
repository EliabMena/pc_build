import { expect, test } from 'bun:test'
import { copiarEnlace, copiarEnlaceSiVigente } from './share'

test('clipboard rechazado devuelve fallo manejable', async () => {
  const resultado = await copiarEnlace('https://ejemplo.invalid/configuracion/abc', async () => {
    throw new Error('permiso denegado')
  })

  expect(resultado).toBe(false)
})

test('clipboard resuelto tras editar no repone estado de copia', async () => {
  let revisionActual = 8
  let completar!: () => void
  const pendiente = new Promise<void>((resolve) => { completar = resolve })
  let estado: 'copiado' | 'error' | null = null
  const tarea = copiarEnlaceSiVigente(
    'https://ejemplo.invalid/configuracion/abc',
    () => pendiente,
    8,
    () => revisionActual,
    (copiado) => { estado = copiado ? 'copiado' : 'error' },
  )

  revisionActual += 1
  completar()
  await tarea

  expect(estado).toBeNull()
})
