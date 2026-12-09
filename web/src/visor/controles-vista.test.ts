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
  desplazamientoDespiece,
  elegirVistaMontaje,
  factorDespiece,
  nombreCaptura,
  piezasVisibles,
} from './controles-vista'
import { crearMontajeAnimado, type MontajeAnimado } from './montaje-animado'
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
  function montar(): {
    banco: Banco
    caso: THREE.Group
    vidrio: THREE.Object3D
    cablesGabinete: THREE.Object3D
    rotor: THREE.Object3D
    gpu: THREE.Group
    cpu: THREE.Group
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

    const bancoDePrueba = banco()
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
    }
  }

  test('el panel de vidrio y los cables se quitan y se ponen', () => {
    const { banco: montado, vidrio, cablesGabinete } = montar()

    montado.montaje.aplicarControles(alternarControl(CONTROLES_INICIALES, 'vidrio'), null)
    expect(vidrio.visible).toBe(false)
    expect(cablesGabinete.visible).toBe(true)

    montado.montaje.aplicarControles(alternarControl(CONTROLES_INICIALES, 'cables'), null)
    expect(cablesGabinete.visible).toBe(false)
    expect(montado.cables()?.visible).toBe(false)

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

  test('la pieza sola oculta el resto y deja de ofrecer piezas ocultas al teclado', () => {
    const { banco: montado, caso, gpu, cpu } = montar()

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'pieza'),
      3,
    )
    expect(cpu.visible).toBe(true)
    expect(gpu.visible).toBe(false)
    expect(caso.visible).toBe(false)
    expect(montado.cables()?.visible).toBe(false)
    expect(montado.montaje.seleccionables()).toEqual([3])

    montado.montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'pieza'),
      2,
    )
    expect(cpu.visible).toBe(false)
    expect(gpu.visible).toBe(true)
    expect(montado.montaje.seleccionables()).toEqual([2])
  })
})
