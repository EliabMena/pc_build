/**
 * Regresión de los controles de vista (spec 4.6).
 *
 * Cubre el estado puro, el panel y la aplicación sobre el montaje animado con
 * grupos de three.js y modelos falsos, sin WebGL ni DOM de navegador.
 */
import { describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import type { Categoria } from '../lib/categories'
import type { ModeloCargado } from './carga'
import type { Anclaje, PiezaEnVisor } from './configuracion'
import {
  CONTROLES_INICIALES,
  alternarControl,
  controlesIniciales,
  desplazamientoDespiece,
  elegirVistaMontaje,
  factorDespiece,
  nombreCaptura,
  piezasVisibles,
} from './controles-vista'
import { crearMontajeAnimado, DURACION_DESPIECE, type MontajeAnimado } from './montaje-animado'
import type { ClaveModelo } from './registro'

function pieza(
  categoria: Categoria,
  anclaje: Anclaje,
  clave: ClaveModelo,
  componenteId: number,
): PiezaEnVisor {
  return { categoria, clave, anclaje, componenteId }
}

function cargado(piezaEnVisor: PiezaEnVisor, modelo: THREE.Group): ModeloCargado {
  return { pieza: piezaEnVisor, modelo }
}

function modeloConCaja(nombre: string, lado = 4): THREE.Group {
  const modelo = new THREE.Group()
  modelo.name = nombre
  modelo.add(new THREE.Mesh(new THREE.BoxGeometry(lado, lado, lado), new THREE.MeshBasicMaterial()))
  return modelo
}

interface Banco {
  grupo: THREE.Group
  montaje: MontajeAnimado
  cables: () => THREE.Object3D | undefined
}

function banco(animaciones = false): Banco {
  const grupo = new THREE.Group()
  const montaje = crearMontajeAnimado({
    grupo,
    liberar: () => {},
    construirCables: () => {
      const raiz = new THREE.Group()
      raiz.name = 'cables_montaje'
      raiz.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()))
      return raiz
    },
    animaciones,
  })
  return {
    grupo,
    montaje,
    cables: () => grupo.getObjectByName('cables_montaje'),
  }
}

describe('estado de los controles de vista (4.6)', () => {
  test('el estado inicial deja la escena completa y sin giro automático', () => {
    expect(CONTROLES_INICIALES).toEqual({
      vidrio: true,
      cables: true,
      ventiladores: true,
      rgb: true,
      giroAutomatico: false,
      vista: 'conjunto',
    })
  })

  test('alternar un control no cambia el resto ni el modo de vista', () => {
    const estado = alternarControl(CONTROLES_INICIALES, 'vidrio')
    expect(estado.vidrio).toBe(false)
    expect(estado.cables).toBe(true)
    expect(estado.vista).toBe('conjunto')
    expect(alternarControl(estado, 'vidrio').vidrio).toBe(true)
  })

  test('el perfil bajo abre con los cables apagados y el resto del estado intacto', () => {
    expect(controlesIniciales(false)).toEqual({
      ...CONTROLES_INICIALES,
      cables: false,
    })
    expect(controlesIniciales(true)).toEqual(CONTROLES_INICIALES)
    // El objeto inicial no se comparte: cambiar el estado no lo muta.
    expect(controlesIniciales(false)).not.toBe(CONTROLES_INICIALES)
  })

  test('elegir el modo de vista conserva los interruptores', () => {
    const estado = elegirVistaMontaje(CONTROLES_INICIALES, 'despiece')
    expect(estado.vista).toBe('despiece')
    expect(estado.rgb).toBe(true)
  })

  test('solo la vista de despiece activa el factor de separación', () => {
    expect(factorDespiece('despiece')).toBe(1)
    expect(factorDespiece('conjunto')).toBe(0)
    expect(factorDespiece('pieza')).toBe(0)
  })

  test('cada pieza se separa según su montaje y las bases no se mueven', () => {
    const cpu = { categoria: 'cpu' as const, anclaje: { tipo: 'cpu' } }
    const gpu = { categoria: 'gpu' as const, anclaje: { tipo: 'gpu' } }
    const ram = { categoria: 'memory' as const, anclaje: { tipo: 'ram', ranura: 1 } }
    const m2 = { categoria: 'storage' as const, anclaje: { tipo: 'm2', indice: 0 } }
    const sata = { categoria: 'storage' as const, anclaje: { tipo: 'sata', indice: 0 } }
    const placa = { categoria: 'motherboard' as const, anclaje: { tipo: 'placa' } }

    expect(desplazamientoDespiece(cpu)).toEqual([0, 0, 7])
    expect(desplazamientoDespiece(gpu)).toEqual([0, 0, 12])
    expect(desplazamientoDespiece(ram)).toEqual([0, 0, 9])
    expect(desplazamientoDespiece(m2)).toEqual([0, 0, 5])
    expect(desplazamientoDespiece(sata)).toEqual([0, 6, 0])
    expect(desplazamientoDespiece(placa)).toEqual([0, 0, 0])
  })

  test('la vista de pieza sola aísla solo la pieza elegida', () => {
    const piezas = [{ componenteId: 1 }, { componenteId: 2 }, { componenteId: 2 }]
    const vista = elegirVistaMontaje(CONTROLES_INICIALES, 'pieza')

    expect(piezasVisibles(vista, 1, piezas)).toEqual(new Set([1]))
    expect(piezasVisibles(vista, 2, piezas)).toEqual(new Set([2]))
    expect(piezasVisibles(vista, 3, piezas)).toBeNull()
    expect(piezasVisibles(vista, null, piezas)).toBeNull()
    expect(piezasVisibles(CONTROLES_INICIALES, 1, piezas)).toBeNull()
  })

  test('la captura usa fecha local en el nombre del archivo', () => {
    expect(nombreCaptura(new Date(2026, 11, 9, 8, 5, 7))).toBe(
      'configuracion-pc-2026-12-09-080507.png',
    )
  })
})

describe('controles aplicados al montaje (4.6)', () => {
  function montar(animaciones = false): {
    banco: Banco
    caso: THREE.Group
    vidrio: THREE.Object3D
    cablesGabinete: THREE.Object3D
    rotor: THREE.Object3D
    gpu: THREE.Group
    cpu: THREE.Group
    piezas: PiezaEnVisor[]
  } {
    const caso = new THREE.Group()
    caso.name = 'case_midtower'
    const vidrio = new THREE.Group()
    vidrio.name = 'glass_panel'
    const cablesGabinete = new THREE.Group()
    cablesGabinete.name = 'cables'
    const rotor = new THREE.Group()
    rotor.name = 'fan_rotor'
    rotor.userData.speed = 4
    caso.add(vidrio, cablesGabinete, rotor, modeloConCaja('gabinete'))

    const gpu = modeloConCaja('gpu')
    const cpu = modeloConCaja('cpu')

    const bancoDePrueba = banco(animaciones)
    const piezas = [
      pieza('case', { tipo: 'gabinete' }, 'case_midtower', 1),
      pieza('gpu', { tipo: 'gpu' }, 'gpu_nvidia', 2),
      pieza('cpu', { tipo: 'cpu' }, 'cpu_amd', 3),
    ]
    bancoDePrueba.montaje.retirar(piezas)
    bancoDePrueba.montaje.agregar([
      cargado(piezas[0]!, caso),
      cargado(piezas[1]!, gpu),
      cargado(piezas[2]!, cpu),
    ])
    return {
      banco: bancoDePrueba,
      caso,
      vidrio,
      cablesGabinete,
      rotor,
      gpu,
      cpu,
      piezas,
    }
  }

  /**
   * Avanza hasta pasado cualquier transición. No exige que `actualizar`
   * devuelva `false`: los ventiladores encendidos siguen animando por diseño.
   */
  function asentar(montaje: MontajeAnimado): void {
    for (let paso = 0; paso < 60; paso += 1) {
      montaje.actualizar(0.05)
    }
  }

  const RAM = pieza('memory', { tipo: 'ram', ranura: 1 }, 'ram_rgb', 4)

  test('el panel de vidrio y los cables se quitan y se ponen', () => {
    const { banco: montado, vidrio, cablesGabinete } = montar()

    montado.montaje.aplicarControles(alternarControl(CONTROLES_INICIALES, 'vidrio'), null)
    expect(vidrio.visible).toBe(false)
    expect(cablesGabinete.visible).toBe(true)

    montado.montaje.aplicarControles(alternarControl(CONTROLES_INICIALES, 'cables'), null)
    expect(cablesGabinete.visible).toBe(false)
    // Apagados se retiran del grupo: el interruptor los reconstruye al volver.
    expect(montado.cables()).toBeUndefined()

    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(vidrio.visible).toBe(true)
    expect(cablesGabinete.visible).toBe(true)
    expect(montado.cables()?.visible).toBe(true)
  })

  test('los ventiladores giran solo con el interruptor encendido', () => {
    const { banco: montado, rotor } = montar()

    montado.montaje.aplicarControles(
      alternarControl(CONTROLES_INICIALES, 'ventiladores'),
      null,
    )
    montado.montaje.actualizar(0.5)
    expect(rotor.rotation.z).toBe(0)

    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    montado.montaje.actualizar(0.5)
    expect(rotor.rotation.z).toBeCloseTo(-2, 5)
  })

  test('el RGB enciende y apaga el led del modelo y detiene su animación', () => {
    const caso = modeloConCaja('case_midtower')
    const gpu = modeloConCaja('gpu')
    const encendidos: boolean[] = []
    let ticks = 0
    gpu.userData.setLed = (encendido: boolean) => encendidos.push(encendido)
    gpu.userData.tick = () => {
      ticks += 1
    }

    const bancoDePrueba = banco()
    const piezas = [
      pieza('case', { tipo: 'gabinete' }, 'case_midtower', 1),
      pieza('gpu', { tipo: 'gpu' }, 'gpu_nvidia', 2),
    ]
    bancoDePrueba.montaje.retirar(piezas)
    bancoDePrueba.montaje.agregar([
      cargado(piezas[0]!, caso),
      cargado(piezas[1]!, gpu),
    ])

    bancoDePrueba.montaje.aplicarControles(
      alternarControl(CONTROLES_INICIALES, 'rgb'),
      null,
    )
    expect(encendidos.at(-1)).toBe(false)
    const antes = ticks
    bancoDePrueba.montaje.actualizar(0.4)
    expect(ticks).toBe(antes)

    bancoDePrueba.montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(encendidos.at(-1)).toBe(true)
    bancoDePrueba.montaje.actualizar(0.4)
    expect(ticks).toBeGreaterThan(antes)
  })

  test('no repite setLed cuando el estado RGB no cambió', () => {
    const caso = modeloConCaja('case_midtower')
    const gpu = modeloConCaja('gpu')
    const encendidos: boolean[] = []
    gpu.userData.setLed = (encendido: boolean) => encendidos.push(encendido)

    const bancoDePrueba = banco()
    const piezas = [
      pieza('case', { tipo: 'gabinete' }, 'case_midtower', 1),
      pieza('gpu', { tipo: 'gpu' }, 'gpu_nvidia', 2),
    ]
    bancoDePrueba.montaje.retirar(piezas)
    bancoDePrueba.montaje.agregar([cargado(piezas[0]!, caso), cargado(piezas[1]!, gpu)])
    expect(encendidos).toEqual([true])

    // Cambiar otro control no debe regenerar las texturas del LED.
    bancoDePrueba.montaje.aplicarControles(
      alternarControl(CONTROLES_INICIALES, 'vidrio'),
      null,
    )
    expect(encendidos).toEqual([true])

    bancoDePrueba.montaje.aplicarControles(
      alternarControl(CONTROLES_INICIALES, 'rgb'),
      null,
    )
    expect(encendidos).toEqual([true, false])

    bancoDePrueba.montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(encendidos).toEqual([true, false, true])

    // Desmontar olvida el estado: al reinsertar el mismo modelo se reaplica.
    bancoDePrueba.montaje.desmontar()
    bancoDePrueba.montaje.retirar(piezas)
    bancoDePrueba.montaje.agregar([cargado(piezas[0]!, caso), cargado(piezas[1]!, gpu)])
    expect(encendidos).toEqual([true, false, true, true])
  })


  test('el despiece separa cada pieza y volver al conjunto la devuelve a su sitio', () => {
    const { banco: montado, cpu, gpu } = montar()
    const cpuBase = cpu.position.clone()
    const gpuBase = gpu.position.clone()

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    expect(cpu.position.z).toBeCloseTo(cpuBase.z + 7, 6)
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)

    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(cpu.position.z).toBeCloseTo(cpuBase.z, 6)
    expect(gpu.position.z).toBeCloseTo(gpuBase.z, 6)

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    expect(cpu.position.z).toBeCloseTo(cpuBase.z + 7, 6)
  })

  test('añadir o quitar piezas durante el despiece no salta ni resta dos veces el desplazamiento', () => {
    const { banco: montado, gpu, cpu, piezas } = montar(true)
    asentar(montado.montaje)
    const gpuBase = gpu.position.clone()
    const cpuBase = cpu.position.clone()

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    asentar(montado.montaje)
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)
    expect(cpu.position.z).toBeCloseTo(cpuBase.z + 7, 6)

    // Carga tardía con el despiece ya asentado: las piezas quietas conservan
    // su separación y no vuelven a la pose base.
    montado.montaje.agregar([cargado(RAM, modeloConCaja('ram'))])
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)
    expect(cpu.position.z).toBeCloseTo(cpuBase.z + 7, 6)
    asentar(montado.montaje)
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)

    // Baja durante el despiece: la que se queda no se mueve y la que sale
    // arranca desde su pose separada, no desde la base.
    montado.montaje.retirar([piezas[0]!, piezas[1]!, RAM])
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)
    expect(cpu.position.z).toBeCloseTo(cpuBase.z + 7, 6)
    asentar(montado.montaje)
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)
  })

  test('una carga tardía a mitad de la transición de despiece no devuelve la escena a la base', () => {
    const { banco: montado, gpu } = montar(true)
    asentar(montado.montaje)
    const gpuBase = gpu.position.clone()

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    montado.montaje.actualizar(DURACION_DESPIECE / 2)
    const durante = gpu.position.z
    expect(durante).toBeGreaterThan(gpuBase.z + 3)
    expect(durante).toBeLessThan(gpuBase.z + 12)

    montado.montaje.agregar([cargado(RAM, modeloConCaja('ram'))])
    expect(gpu.position.z).toBeCloseTo(durante, 6)
    asentar(montado.montaje)
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)
  })

  test('una carga tardía a mitad de una entrada no deja la pose acumulada', () => {
    const { banco: montado, gpu } = montar(true)
    montado.montaje.actualizar(0.1)
    const durante = gpu.position.z

    montado.montaje.agregar([cargado(RAM, modeloConCaja('ram'))])
    asentar(montado.montaje)
    const base = gpu.position.clone()
    expect(base.z).toBeLessThan(durante)

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    asentar(montado.montaje)
    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    asentar(montado.montaje)
    expect(gpu.position.toArray()).toEqual(base.toArray())
  })

  test('alternar el despiece rápido no acumula y la restauración es exacta', () => {
    const { banco: montado, gpu, cpu } = montar(true)
    asentar(montado.montaje)
    const gpuBase = gpu.position.clone()
    const cpuBase = cpu.position.clone()

    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      montado.montaje.aplicarControles(
        elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
        null,
      )
      montado.montaje.actualizar(0.04)
      montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
      montado.montaje.actualizar(0.03)
    }
    montado.montaje.agregar([cargado(RAM, modeloConCaja('ram'))])
    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    asentar(montado.montaje)

    expect(gpu.position.toArray()).toEqual(gpuBase.toArray())
    expect(cpu.position.toArray()).toEqual(cpuBase.toArray())

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    asentar(montado.montaje)
    expect(gpu.position.toArray()).toEqual([
      gpuBase.x,
      gpuBase.y,
      gpuBase.z + 12,
    ])

    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    asentar(montado.montaje)
    expect(gpu.position.toArray()).toEqual(gpuBase.toArray())
    expect(cpu.position.toArray()).toEqual(cpuBase.toArray())
  })

  test('sin animaciones el despiece asienta en el acto y las altas y bajas no acumulan', () => {
    const { banco: montado, gpu, cpu, piezas } = montar(false)
    const gpuBase = gpu.position.clone()
    const cpuBase = cpu.position.clone()

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)

    montado.montaje.agregar([cargado(RAM, modeloConCaja('ram'))])
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)

    montado.montaje.retirar([piezas[0]!, piezas[1]!, RAM])
    expect(gpu.position.z).toBeCloseTo(gpuBase.z + 12, 6)
    expect(cpu.position.z).toBeCloseTo(cpuBase.z + 7, 6)

    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(gpu.position.toArray()).toEqual(gpuBase.toArray())
  })

  test('los cables se ocultan en despiece y vuelven visibles al restaurar el conjunto', () => {
    const { banco: montado } = montar(true)
    asentar(montado.montaje)
    expect(montado.cables()?.visible).toBe(true)

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    expect(montado.cables()?.visible).toBe(false)
    asentar(montado.montaje)
    expect(montado.cables()?.visible).toBe(false)

    montado.montaje.agregar([cargado(RAM, modeloConCaja('ram'))])
    asentar(montado.montaje)
    expect(montado.cables()?.visible).toBe(false)

    montado.montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(montado.cables()?.visible).toBe(false)
    asentar(montado.montaje)
    expect(montado.cables()?.visible).toBe(true)
  })

  test('los cables se reconstruyen con la pose de conjunto aunque el despiece esté activo', () => {
    const grupo = new THREE.Group()
    const posicionesGpu: number[][] = []
    const montaje = crearMontajeAnimado({
      grupo,
      liberar: () => {},
      construirCables: (cargados) => {
        const gpu = cargados.find((entrada) => entrada.modelo.name === 'gpu_cable')
        if (gpu !== undefined) {
          posicionesGpu.push(gpu.modelo.position.toArray())
        }
        const raiz = new THREE.Group()
        raiz.name = 'cables_montaje'
        return raiz
      },
    })
    const casoP = pieza('case', { tipo: 'gabinete' }, 'case_midtower', 1)
    const gpuP = pieza('gpu', { tipo: 'gpu' }, 'gpu_nvidia', 2)
    const gpu = modeloConCaja('gpu_cable')
    montaje.retirar([casoP, gpuP])
    montaje.agregar([cargado(casoP, modeloConCaja('case_midtower')), cargado(gpuP, gpu)])
    asentar(montaje)
    const base = gpu.position.toArray()

    montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    asentar(montaje)
    expect(gpu.position.toArray()).not.toEqual(base)

    // La reconstrucción forzada por la carga tardía debe leer la pose base,
    // no la posición separada que se está dibujando.
    montaje.agregar([cargado(RAM, modeloConCaja('ram_cable'))])
    expect(posicionesGpu.at(-1)).toEqual(base)
  })

  test('la pieza sola oculta el resto y el teclado sigue recorriendo todas las piezas', () => {
    const { banco: montado, caso, gpu, cpu } = montar()

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'pieza'),
      3,
    )
    expect(cpu.visible).toBe(true)
    expect(gpu.visible).toBe(false)
    expect(caso.visible).toBe(false)
    expect(montado.cables()?.visible).toBe(false)
    expect(montado.montaje.seleccionables()).toEqual([1, 2, 3])

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'pieza'),
      2,
    )
    expect(cpu.visible).toBe(false)
    expect(gpu.visible).toBe(true)
    expect(montado.montaje.seleccionables()).toEqual([1, 2, 3])
  })
})
