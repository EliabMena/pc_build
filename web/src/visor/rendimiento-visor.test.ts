/**
 * Rendimiento del ciclo del visor (spec 4.7).
 *
 * Cubre las dos palancas que no dependen del equipo gráfico: el tope de cuadros
 * de los perfiles débiles y la pausa cuando el visor no está visible. Incluye
 * una medición del costo de CPU del bucle para dejar constancia técnica del
 * presupuesto por cuadro; la tasa real de GPU se valida en el navegador.
 */
import { expect, test } from 'bun:test'
import { elegirCalidad, type PerfilDispositivo } from './calidad-visor'
import { iniciarCicloVisor, type CicloVisor } from './ciclo-visor'
import { crearMedidorFps } from './contador-fps'

interface RelojControlado {
  pedirCuadro: (siguiente: (ahora: number) => void) => number
  cancelarCuadro: (identificador: number) => void
  ahora: () => number
  avanzar: (ms?: number) => void
  hayCuadroPendiente: () => boolean
  cancelaciones: () => number
}

function relojControlado(): RelojControlado {
  let tiempo = 0
  let pendiente: ((ahora: number) => void) | null = null
  let identificador = 0
  let cancelaciones = 0
  return {
    pedirCuadro: (siguiente) => {
      pendiente = siguiente
      identificador += 1
      return identificador
    },
    cancelarCuadro: () => {
      cancelaciones += 1
      pendiente = null
    },
    ahora: () => tiempo,
    avanzar: (ms = 1000 / 60) => {
      tiempo += ms
      const cuadro = pendiente
      pendiente = null
      cuadro?.(tiempo)
    },
    hayCuadroPendiente: () => pendiente !== null,
    cancelaciones: () => cancelaciones,
  }
}

interface CicloDePrueba {
  ciclo: CicloVisor
  reloj: RelojControlado
  cuentas: () => number
  dibujos: () => number
  deltas: () => readonly number[]
}

function cicloDePrueba(
  animando: boolean,
  limiteFps?: number,
): CicloDePrueba {
  const reloj = relojControlado()
  let cuentas = 0
  let dibujos = 0
  const deltas: number[] = []
  const ciclo = iniciarCicloVisor({
    pedirCuadro: reloj.pedirCuadro,
    cancelarCuadro: reloj.cancelarCuadro,
    ahora: reloj.ahora,
    animarMontaje: (dt) => {
      cuentas += 1
      deltas.push(dt)
      return animando
    },
    actualizarControles: () => false,
    mantenerFuera: () => false,
    dibujar: () => {
      dibujos += 1
    },
    limiteFps,
  })
  return {
    ciclo,
    reloj,
    cuentas: () => cuentas,
    dibujos: () => dibujos,
    deltas: () => deltas,
  }
}

test('pausar suelta el RAF y detiene actualizaciones y dibujos', () => {
  const prueba = cicloDePrueba(true)
  prueba.reloj.avanzar()

  expect(prueba.cuentas()).toBe(1)
  expect(prueba.dibujos()).toBe(1)

  prueba.ciclo.pausar()
  expect(prueba.ciclo.estaActivo()).toBe(false)
  expect(prueba.reloj.cancelaciones()).toBe(1)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(false)

  prueba.reloj.avanzar(5000)
  expect(prueba.cuentas()).toBe(1)
  expect(prueba.dibujos()).toBe(1)
})

test('reanudar agenda de nuevo y no convierte el tiempo pausado en salto', () => {
  const prueba = cicloDePrueba(true)
  prueba.reloj.avanzar()
  prueba.ciclo.pausar()
  prueba.reloj.avanzar(10_000)

  prueba.ciclo.reanudar()
  expect(prueba.ciclo.estaActivo()).toBe(true)
  expect(prueba.reloj.hayCuadroPendiente()).toBe(true)

  prueba.reloj.avanzar()
  expect(prueba.cuentas()).toBe(2)
  expect(prueba.dibujos()).toBe(2)
  expect(prueba.deltas()[1]).toBeCloseTo(1 / 60, 3)
})

test('cancelar estando pausado no deja cuadros ni errores', () => {
  const prueba = cicloDePrueba(true)
  prueba.ciclo.pausar()
  prueba.ciclo.cancelar()

  expect(prueba.reloj.hayCuadroPendiente()).toBe(false)
  expect(prueba.ciclo.estaActivo()).toBe(false)
  prueba.reloj.avanzar(1000)
  expect(prueba.cuentas()).toBe(0)
})

test('el tope de 30 fps procesa uno de cada dos cuadros de 60 Hz', () => {
  const prueba = cicloDePrueba(true, 30)

  for (let cuadro = 0; cuadro < 10; cuadro += 1) {
    prueba.reloj.avanzar(1000 / 60)
  }

  expect(prueba.cuentas()).toBe(5)
  expect(prueba.dibujos()).toBe(5)
  // El delta acumula los dos cuadros de RAF: 33 ms por cuadro procesado.
  for (const delta of prueba.deltas()) {
    expect(delta).toBeGreaterThan(0.032)
    expect(delta).toBeLessThan(0.035)
  }
})

test('sin tope se procesa cada cuadro de 60 Hz', () => {
  const prueba = cicloDePrueba(true, 60)

  for (let cuadro = 0; cuadro < 10; cuadro += 1) {
    prueba.reloj.avanzar(1000 / 60)
  }

  expect(prueba.cuentas()).toBe(10)
  expect(prueba.dibujos()).toBe(10)
})

test('en reposo 600 cuadros no piden ni un dibujo', () => {
  const prueba = cicloDePrueba(false)

  for (let cuadro = 0; cuadro < 600; cuadro += 1) {
    prueba.reloj.avanzar(1000 / 60)
  }

  expect(prueba.cuentas()).toBe(600)
  expect(prueba.dibujos()).toBe(0)
})

test('medición: costo de CPU del ciclo por cuadro', () => {
  const medir = (animando: boolean) => {
    const prueba = cicloDePrueba(animando, 60)
    const cuadros = 20_000
    const inicio = performance.now()
    for (let cuadro = 0; cuadro < cuadros; cuadro += 1) {
      prueba.reloj.avanzar(1000 / 60)
    }
    const transcurrido = performance.now() - inicio
    prueba.ciclo.cancelar()
    return {
      microsegundos: (transcurrido * 1000) / cuadros,
      dibujos: prueba.dibujos(),
    }
  }

  const reposo = medir(false)
  const activo = medir(true)
  console.log(
    `[4.7] ciclo: reposo ${reposo.microsegundos.toFixed(2)} µs/cuadro, ` +
      `activo ${activo.microsegundos.toFixed(2)} µs/cuadro (${activo.dibujos} dibujos)`,
  )

  expect(reposo.dibujos).toBe(0)
  expect(activo.dibujos).toBe(20_000)
  // Presupuesto de CPU: muy por debajo de los 16.7 ms de un cuadro a 60 Hz.
  expect(reposo.microsegundos).toBeLessThan(1000)
  expect(activo.microsegundos).toBeLessThan(1000)
})

test('medición: decisión de calidad por equipo', () => {
  const perfil: PerfilDispositivo = {
    movil: false,
    nucleos: 8,
    memoriaGb: 16,
    movimientoReducido: false,
    pixelRatio: 2,
  }
  const iteraciones = 100_000
  const inicio = performance.now()
  for (let vez = 0; vez < iteraciones; vez += 1) {
    elegirCalidad(perfil)
  }
  const transcurrido = performance.now() - inicio
  console.log(
    `[4.7] calidad: ${((transcurrido * 1000) / iteraciones).toFixed(3)} µs/decisión`,
  )

  expect(transcurrido).toBeLessThan(1000)
})

test('el contador FPS real cuenta los dibujos del ciclo y cae a 0 en pausa', () => {
  const reloj = relojControlado()
  const medidor = crearMedidorFps()
  const ciclo = iniciarCicloVisor({
    pedirCuadro: reloj.pedirCuadro,
    cancelarCuadro: reloj.cancelarCuadro,
    ahora: reloj.ahora,
    animarMontaje: () => true,
    actualizarControles: () => false,
    mantenerFuera: () => false,
    dibujar: () => medidor.registrar(reloj.ahora()),
  })

  for (let cuadro = 0; cuadro < 61; cuadro += 1) {
    reloj.avanzar(1000 / 60)
  }
  const tasa = medidor.valor(reloj.ahora())
  expect(tasa).not.toBeNull()
  expect(tasa!).toBeCloseTo(60, 0)

  // Sin dibujos nuevos la ventana se vacía: el contador refleja la pausa.
  const pausa = reloj.ahora()
  ciclo.pausar()
  expect(medidor.valor(pausa + 2000)).toBe(0)

  ciclo.cancelar()
})
