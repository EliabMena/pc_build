import { expect, test } from 'bun:test'
import { aplicarErrorSiRevisionActual, aplicarSiRevisionActual, previsualizarSiVigente, revisionesTrasEdicion, revisionesTrasGuardar } from './guardado-configuracion'
import { modulosDeVistaPrevia, piezasConModulos, piezasEnVisor } from '../visor/configuracion'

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

test('guardar invalida los guardados en vuelo y conserva la vista previa vigente', () => {
  expect(revisionesTrasGuardar({ guardado: 3, vistaPrevia: 5 })).toEqual({
    guardado: 4,
    vistaPrevia: 5,
  })
})

test('editar invalida las respuestas de guardado y de vista previa', () => {
  expect(revisionesTrasEdicion({ guardado: 3, vistaPrevia: 5 })).toEqual({
    guardado: 4,
    vistaPrevia: 6,
  })
})

test('guardar durante una validación en vuelo revalida y no deja el panel colgado', async () => {
  let revisiones = { guardado: 1, vistaPrevia: 1 }
  let informe: string | null = null
  let cargando = true
  let completarActual: ((valor: string) => void) | null = null

  const lanzarValidacion = () =>
    previsualizarSiVigente<string>(
      revisiones.guardado,
      () => revisiones.guardado,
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

  revisiones = revisionesTrasGuardar(revisiones)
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

test('guardar mientras carga la vista previa conserva sus módulos de RAM', async () => {
  const memoria = { id: 7, category: 'memory' as const, quantity: 1, model_key: 'ram_ddr5' }
  let revisiones = revisionesTrasEdicion({ guardado: 0, vistaPrevia: 0 })
  let modulos = new Map<string, number | null>()
  let completar!: (valor: {
    components: { category: 'memory'; component: { id: number }; modules: number }[]
  }) => void

  const cancelar = previsualizarSiVigente(
    revisiones.vistaPrevia,
    () => revisiones.vistaPrevia,
    () =>
      new Promise<{
        components: { category: 'memory'; component: { id: number }; modules: number }[]
      }>((resolve) => {
        completar = resolve
      }),
    (resultado) => {
      modulos = modulosDeVistaPrevia(resultado.components)
    },
    () => {},
  )
  await new Promise((resolve) => setTimeout(resolve, 200))

  revisiones = revisionesTrasGuardar(revisiones)
  completar({ components: [{ category: 'memory', component: { id: 7 }, modules: 2 }] })
  await Promise.resolve()
  await Promise.resolve()

  const ram = piezasEnVisor(piezasConModulos([memoria], modulos)).filter(
    (pieza) => pieza.categoria === 'memory',
  )
  cancelar()
  expect(ram.length).toBe(2)
})

test('una edición posterior sí descarta la vista previa en vuelo', async () => {
  const memoria = { id: 7, category: 'memory' as const, quantity: 1, model_key: 'ram_ddr5' }
  let revisiones = revisionesTrasEdicion({ guardado: 0, vistaPrevia: 0 })
  let modulos = new Map<string, number | null>()
  let completar!: (valor: {
    components: { category: 'memory'; component: { id: number }; modules: number }[]
  }) => void

  const cancelar = previsualizarSiVigente(
    revisiones.vistaPrevia,
    () => revisiones.vistaPrevia,
    () =>
      new Promise<{
        components: { category: 'memory'; component: { id: number }; modules: number }[]
      }>((resolve) => {
        completar = resolve
      }),
    (resultado) => {
      modulos = modulosDeVistaPrevia(resultado.components)
    },
    () => {},
  )
  await new Promise((resolve) => setTimeout(resolve, 200))

  revisiones = revisionesTrasEdicion(revisiones)
  completar({ components: [{ category: 'memory', component: { id: 7 }, modules: 2 }] })
  await Promise.resolve()
  await Promise.resolve()

  const ram = piezasEnVisor(piezasConModulos([memoria], modulos)).filter(
    (pieza) => pieza.categoria === 'memory',
  )
  cancelar()
  expect(ram.length).toBe(0)
})
