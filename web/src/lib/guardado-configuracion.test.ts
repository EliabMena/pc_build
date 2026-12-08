import { expect, test } from 'bun:test'
import { aplicarErrorSiRevisionActual, aplicarSiRevisionActual, previsualizarSiVigente, revisionesAlGuardar } from './guardado-configuracion'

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

test('descarta respuesta de preview tardía luego de cambiar el borrador', async () => {
  let revision = 1
  let completar!: (valor: string) => void
  let resultado: string | null = null
  const cancelar = previsualizarSiVigente<string>(1, () => revision, () => new Promise((resolve) => { completar = resolve }), (valor) => { resultado = valor }, () => {})
  await new Promise((resolve) => setTimeout(resolve, 200))
  revision = 2
  completar('resumen anterior')
  await Promise.resolve()
  cancelar()
  expect(resultado).toBeNull()
})

test('error de preview vigente activa estado de error', async () => {
  let fallo = false
  previsualizarSiVigente(1, () => 1, () => Promise.reject(new Error('fallo')), () => {}, () => { fallo = true })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(fallo).toBe(true)
})

test('cambio previo al debounce evita enviar preview obsoleto', async () => {
  let revision = 1
  let pedida = false
  previsualizarSiVigente(1, () => revision, async () => { pedida = true; return 'resultado' }, () => {}, () => {})
  revision = 2
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(pedida).toBe(false)
})

test('guardar sube la revisión y pide revalidar la compatibilidad', () => {
  expect(revisionesAlGuardar({ revision: 3, revalidaciones: 1 })).toEqual({
    revision: 4,
    revalidaciones: 2,
  })
})

test('guardar durante una validación en vuelo revalida y no deja el panel colgado', async () => {
  let revision = 1
  let revalidaciones = 0
  let informe: string | null = null
  let cargando = true
  let completarActual: ((valor: string) => void) | null = null

  const lanzarValidacion = () =>
    previsualizarSiVigente<string>(
      revision,
      () => revision,
      () =>
        new Promise<string>((resolve) => {
          completarActual = resolve
        }),
      (valor) => {
        informe = valor
        cargando = false
      },
      () => {
        cargando = false
      },
    )

  const cancelarVieja = lanzarValidacion()
  await new Promise((resolve) => setTimeout(resolve, 200))
  const responderVieja = completarActual!

  const siguientes = revisionesAlGuardar({ revision, revalidaciones })
  revision = siguientes.revision
  revalidaciones = siguientes.revalidaciones
  cargando = true
  const cancelarNueva = lanzarValidacion()
  await new Promise((resolve) => setTimeout(resolve, 200))
  const responderNueva = completarActual!

  responderVieja('informe anterior')
  await Promise.resolve()
  expect(informe).toBeNull()
  expect(cargando).toBe(true)

  responderNueva('compatible')
  await Promise.resolve()
  expect<string | null>(informe).toBe('compatible')
  expect(cargando).toBe(false)

  cancelarVieja()
  cancelarNueva()
})
