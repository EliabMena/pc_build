import { expect, test } from 'bun:test'
import { idsDesdeEnlaces } from './comparar'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const D = '44444444-4444-4444-8444-444444444444'

test('extrae identificadores de enlaces guardados e identificadores sueltos', () => {
  const texto = `https://pc.example/configuracion/${A}?juego=cs2\n${B}`

  expect(idsDesdeEnlaces(texto)).toEqual([A, B])
})

test('ignora enlaces de otras pantallas y texto que no es un identificador', () => {
  expect(
    idsDesdeEnlaces('https://pc.example/catalogo/abc no-es-un-identificador'),
  ).toEqual([])
})

test('quita duplicados y limita a tres configuraciones', () => {
  expect(idsDesdeEnlaces([A, B, C, A, D].join('\n'))).toEqual([A, B, C])
})

test('sin texto no devuelve nada', () => {
  expect(idsDesdeEnlaces('   ')).toEqual([])
})
