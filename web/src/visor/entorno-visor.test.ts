/**
 * Entorno de estudio del visor (spec 4.7).
 *
 * `PMREMGenerator.fromScene` devuelve un render target. La prueba fija el
 * contrato del ciclo de vida: el target se conserva porque es el dueño de la
 * textura, el generador se descarta en cuanto termina y la liberación es
 * idempotente. Cubre el desmontaje y la limpieza repetida tras una pérdida de
 * contexto sin crear un contexto WebGL real.
 */
import { expect, test } from 'bun:test'
import * as THREE from 'three'
import {
  crearEntornoEstudio,
  type GeneradorEntorno,
  type ObjetivoEntorno,
} from './entorno-visor'

interface BancoEntorno {
  generador: GeneradorEntorno
  textura: THREE.Texture
  disposiciones: () => number
  texturaDisposiciones: () => number
  generadorDisposiciones: () => number
  /** Escenas y sigma que recibió `fromScene`. */
  solicitudes: () => readonly { escena: THREE.Scene; sigma: number | undefined }[]
}

/**
 * Generador falso con un target contable. La textura también cuenta sus
 * llamadas a `dispose` para comprobar que el módulo no la libera por separado.
 */
function bancoEntorno(): BancoEntorno {
  const textura = new THREE.Texture()
  let texturaDisposiciones = 0
  textura.dispose = () => {
    texturaDisposiciones += 1
  }
  let disposiciones = 0
  const objetivo: ObjetivoEntorno = {
    texture: textura,
    dispose: () => {
      disposiciones += 1
    },
  }
  const solicitudes: { escena: THREE.Scene; sigma: number | undefined }[] = []
  let generadorDisposiciones = 0
  const generador: GeneradorEntorno = {
    fromScene: (escena, sigma) => {
      solicitudes.push({ escena, sigma })
      return objetivo
    },
    dispose: () => {
      generadorDisposiciones += 1
    },
  }
  return {
    generador,
    textura,
    disposiciones: () => disposiciones,
    texturaDisposiciones: () => texturaDisposiciones,
    generadorDisposiciones: () => generadorDisposiciones,
    solicitudes: () => solicitudes,
  }
}

test('conserva el render target y su textura, y descarta el generador una vez', () => {
  const banco = bancoEntorno()

  const entorno = crearEntornoEstudio(() => banco.generador)

  expect(entorno.textura).toBe(banco.textura)
  expect(banco.solicitudes()).toHaveLength(1)
  expect(banco.solicitudes()[0]?.sigma).toBe(0.04)
  expect(banco.generadorDisposiciones()).toBe(1)
  // El target sigue vivo: es el dueño de la textura de la escena.
  expect(banco.disposiciones()).toBe(0)
  expect(banco.texturaDisposiciones()).toBe(0)
})

test('la liberación descarta el target completo una sola vez, no la textura sola', () => {
  const banco = bancoEntorno()
  const entorno = crearEntornoEstudio(() => banco.generador)

  entorno.liberar()

  expect(banco.disposiciones()).toBe(1)
  expect(banco.texturaDisposiciones()).toBe(0)
})

test('liberar de nuevo tras el desmontaje y una pérdida de contexto no repite el dispose', () => {
  const banco = bancoEntorno()
  const entorno = crearEntornoEstudio(() => banco.generador)

  // Desmontaje normal y limpieza repetida que dispara la pérdida de contexto.
  entorno.liberar()
  entorno.liberar()
  entorno.liberar()

  expect(banco.disposiciones()).toBe(1)
  expect(banco.texturaDisposiciones()).toBe(0)
})

test('cada apertura del visor crea y libera su propio target sin tocar al anterior', () => {
  const primero = bancoEntorno()
  const segundo = bancoEntorno()
  const uno = crearEntornoEstudio(() => primero.generador)
  const dos = crearEntornoEstudio(() => segundo.generador)

  uno.liberar()
  expect(primero.disposiciones()).toBe(1)
  expect(segundo.disposiciones()).toBe(0)

  dos.liberar()
  expect(segundo.disposiciones()).toBe(1)
  expect(primero.disposiciones()).toBe(1)
})

test('si el generador falla, se libera igualmente y el error no se oculta', () => {
  let generadorDisposiciones = 0
  const generador: GeneradorEntorno = {
    fromScene: () => {
      throw new Error('sin GPU')
    },
    dispose: () => {
      generadorDisposiciones += 1
    },
  }

  expect(() => crearEntornoEstudio(() => generador)).toThrow('sin GPU')
  expect(generadorDisposiciones).toBe(1)
})
