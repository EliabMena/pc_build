/**
 * Regresión del montaje animado (spec 4.4).
 *
 * Usa grupos de three.js y modelos falsos, sin WebGL ni DOM: comprueba las
 * transiciones, la conciliación de altas y bajas rápidas, los cables ocultos
 * durante la animación y los seguros que se abren con el CPU y la RAM.
 */
import { describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import type { Categoria } from '../lib/categories'
import type { ModeloCargado } from './carga'
import type { Anclaje, PiezaEnVisor } from './configuracion'
import { avisoRepresentacion, identificadorPieza } from './configuracion'
import {
  DURACION_AJUSTE,
  DURACION_DESPIECE,
  DURACION_ENTRADA,
  DURACION_SALIDA,
  crearMontajeAnimado,
  desplazamientoDeMontaje,
  type MontajeAnimado,
} from './montaje-animado'
import {
  CONTROLES_INICIALES,
  controlesIniciales,
  elegirVistaMontaje,
} from './controles-vista'
import type { ClaveModelo } from './registro'

function pieza(
  categoria: Categoria,
  anclaje: Anclaje,
  clave: ClaveModelo = 'cpu_amd',
): PiezaEnVisor {
  return { categoria, clave, anclaje }
}

/** Modelo falso con una caja real para que el montaje pueda medirlo. */
function cargado(piezaEnVisor: PiezaEnVisor, nombre: string): ModeloCargado {
  const modelo = new THREE.Group()
  modelo.name = nombre
  modelo.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial()))
  return { pieza: piezaEnVisor, modelo }
}

/** Unidad SATA sintética con una huella concreta sobre la cubierta. */
function cargadoConMedidas(
  piezaEnVisor: PiezaEnVisor,
  nombre: string,
  ancho: number,
  fondo: number,
): ModeloCargado {
  const modelo = new THREE.Group()
  modelo.name = nombre
  modelo.add(
    new THREE.Mesh(new THREE.BoxGeometry(ancho, 1, fondo), new THREE.MeshBasicMaterial()),
  )
  return { pieza: piezaEnVisor, modelo }
}

interface CablesFalsos {
  construir: (cargados: readonly ModeloCargado[]) => THREE.Object3D | null
  /** Identidades de las piezas con las que se construyó cada grupo. */
  construidos: string[][]
}

/** Cables falsos: un grupo con marca para observar visibilidad y contenido. */
function cablesFalsos(): CablesFalsos {
  const construidos: string[][] = []
  const construir = (cargados: readonly ModeloCargado[]): THREE.Object3D | null => {
    if (cargados.length === 0) {
      return null
    }
    construidos.push(cargados.map((entrada) => identificadorPieza(entrada.pieza)))
    const grupo = new THREE.Group()
    grupo.name = 'cables_falsos'
    grupo.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()))
    return grupo
  }
  return { construir, construidos }
}

interface Banco {
  grupo: THREE.Group
  montaje: MontajeAnimado
  liberados: THREE.Object3D[]
  cables: CablesFalsos
}

function banco(opciones: { animaciones?: boolean } = {}): Banco {
  const grupo = new THREE.Group()
  const liberados: THREE.Object3D[] = []
  const cables = cablesFalsos()
  const montaje = crearMontajeAnimado({
    grupo,
    liberar: (objeto) => liberados.push(objeto),
    construirCables: cables.construir,
    animaciones: opciones.animaciones,
  })
  return { grupo, montaje, liberados, cables }
}

function cablesDe(grupo: THREE.Group): THREE.Object3D | undefined {
  return grupo.getObjectByName('cables_falsos')
}

/** Avanza hasta que no quede ninguna transición. */
function asentar(montaje: MontajeAnimado): void {
  for (let paso = 0; paso < 20; paso += 1) {
    if (!montaje.actualizar(0.1)) {
      return
    }
  }
  throw new Error('el montaje no terminó sus animaciones')
}

const CPU = pieza('cpu', { tipo: 'cpu' }, 'cpu_amd')
const RAM = pieza('memory', { tipo: 'ram', ranura: 1 }, 'ram_rgb')
const GPU = pieza('gpu', { tipo: 'gpu' }, 'gpu_nvidia')
const FUENTE = pieza('psu', { tipo: 'fuente' }, 'psu_generic')
const PLACA = pieza('motherboard', { tipo: 'placa' }, 'mobo_asus')

describe('trayectorias del montaje (4.4)', () => {
  test('cada tipo entra desde su lado y la salida usa la misma trayectoria', () => {
    expect(desplazamientoDeMontaje(CPU).toArray()).toEqual([0, 0, 7])
    expect(desplazamientoDeMontaje(RAM).toArray()).toEqual([0, 0, 9])
    expect(desplazamientoDeMontaje(GPU).toArray()).toEqual([0, 0, 12])
    expect(
      desplazamientoDeMontaje(pieza('storage', { tipo: 'm2', indice: 0 }, 'ssd_m2_nvme')).toArray(),
    ).toEqual([0, 0, 5])
    expect(
      desplazamientoDeMontaje(pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')).toArray(),
    ).toEqual([0, 6, 0])
    expect(desplazamientoDeMontaje(PLACA).lengthSq()).toBe(0)
  })

  test('una pieza entra desde fuera y termina exactamente en su anclaje', () => {
    const { grupo, montaje } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])

    expect(montaje.presentes().has(identificadorPieza(CPU))).toBe(true)
    expect(cpu.modelo.position.z).toBeGreaterThan(7)

    asentar(montaje)
    expect(cpu.modelo.position.z).toBeCloseTo(0.42, 6)
    expect(cpu.modelo.position.x).toBeCloseTo(-1.5, 6)
    expect(grupo.children).toContain(cpu.modelo)
  })

  test('al quitar una pieza sale con la animación inversa y recién después se libera', () => {
    const { grupo, montaje, liberados } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])
    asentar(montaje)
    const destino = cpu.modelo.position.clone()

    montaje.retirar([])
    expect(montaje.presentes().size).toBe(0)
    expect(grupo.children).toContain(cpu.modelo)
    montaje.actualizar(DURACION_SALIDA / 2)
    expect(cpu.modelo.position.z).toBeGreaterThan(destino.z + 1)
    expect(liberados).not.toContain(cpu.modelo)

    asentar(montaje)
    expect(grupo.children).not.toContain(cpu.modelo)
    expect(liberados).toContain(cpu.modelo)
  })
})

describe('ritmo del montaje (4.4)', () => {
  test('la entrada se aprecia: a la mitad sigue fuera de su anclaje', () => {
    const { montaje } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])

    montaje.actualizar(0.5)
    expect(cpu.modelo.position.z).toBeGreaterThan(1)

    asentar(montaje)
    expect(cpu.modelo.position.z).toBeCloseTo(0.42, 6)
  })

  test('la salida se aprecia antes de retirar y liberar el modelo', () => {
    const { grupo, montaje, liberados } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])
    asentar(montaje)

    montaje.retirar([])
    montaje.actualizar(0.5)
    expect(grupo.children).toContain(cpu.modelo)
    expect(liberados).not.toContain(cpu.modelo)

    asentar(montaje)
    expect(grupo.children).not.toContain(cpu.modelo)
    expect(liberados).toContain(cpu.modelo)
  })

  test('el ajuste de una pieza ya montada también se aprecia', () => {
    const { montaje } = banco()
    const placa = cargado(PLACA, 'placa')
    const cpu = cargado(CPU, 'cpu')
    const cooler = cargado(pieza('cooler', { tipo: 'cpu' }, 'cooler_air'), 'cooler')
    montaje.agregar([placa, cpu, cooler])
    asentar(montaje)
    const alturaConCpu = cooler.modelo.position.z

    montaje.retirar([placa.pieza, cooler.pieza])
    montaje.actualizar(0.3)
    const aMitad = cooler.modelo.position.z
    expect(aMitad).toBeLessThan(alturaConCpu)

    asentar(montaje)
    const asentado = cooler.modelo.position.z
    expect(aMitad).toBeGreaterThan(asentado + 0.05)
  })

  test('el despiece también acompaña con un ritmo visible', () => {
    const { montaje } = banco()
    const gpu = cargado({ ...GPU, componenteId: 7 }, 'gpu')
    montaje.agregar([gpu])
    asentar(montaje)

    montaje.aplicarControles(
      {
        vidrio: true,
        cables: false,
        ventiladores: true,
        rgb: true,
        giroAutomatico: false,
        vista: 'despiece',
      },
      7,
    )
    montaje.actualizar(0.5)
    const aMitad = gpu.modelo.position.z

    asentar(montaje)
    expect(aMitad).toBeLessThan(gpu.modelo.position.z - 0.1)
  })

  test('el ritmo conserva la jerarquía entrada, salida y ajuste', () => {
    expect(DURACION_ENTRADA).toBeGreaterThan(DURACION_SALIDA)
    expect(DURACION_SALIDA).toBeGreaterThan(DURACION_AJUSTE)
    expect(DURACION_DESPIECE).toBeGreaterThan(DURACION_AJUSTE)
  })
})

describe('altas y bajas rápidas (4.4)', () => {
  test('libera cada objeto descartado una sola vez', () => {
    const { montaje, liberados } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])
    montaje.agregar([cargado(CPU, 'cpu_duplicado')])
    montaje.desmontar()

    expect(liberados.filter((objeto) => objeto === cpu.modelo)).toHaveLength(1)
  })

  test('reagregar mientras sale no deja dos modelos de la misma pieza', () => {
    const { grupo, montaje, liberados } = banco()
    const primera = cargado(CPU, 'cpu')
    montaje.agregar([primera])
    montaje.actualizar(0.05)

    montaje.retirar([])
    const segunda = cargado(CPU, 'cpu')
    montaje.agregar([segunda])
    const cpuEnGrupo = () =>
      grupo.children.filter((hijo) => hijo !== segunda.modelo && hijo.name === 'cpu')
    expect(grupo.children).toContain(segunda.modelo)
    expect(cpuEnGrupo().length).toBe(0)

    // Varias vueltas sin dejar asentar: siempre queda un solo modelo.
    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      montaje.retirar([])
      montaje.actualizar(0.02)
      const siguiente = cargado(CPU, `cpu_${vuelta}`)
      montaje.agregar([siguiente])
      expect(montaje.presentes().size).toBe(1)
      asentar(montaje)
      expect(grupo.children.filter((hijo) => hijo.name.startsWith('cpu')).length).toBe(1)
    }

    const enEscena = grupo.children.find((hijo) => hijo.name.startsWith('cpu'))
    expect(enEscena).toBeDefined()
    expect(liberados).not.toContain(enEscena)
  })

  test('volver a incluir en el objetivo una pieza que sale la reincorpora sin recargarla', () => {
    const { grupo, montaje, liberados } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])
    asentar(montaje)

    montaje.retirar([])
    montaje.actualizar(DURACION_SALIDA / 2)
    expect(montaje.presentes().has(identificadorPieza(CPU))).toBe(false)
    expect(montaje.enEscena().has(identificadorPieza(CPU))).toBe(true)
    expect(liberados).not.toContain(cpu.modelo)

    montaje.retirar([CPU])
    expect(montaje.presentes().has(identificadorPieza(CPU))).toBe(true)
    expect(montaje.enEscena().has(identificadorPieza(CPU))).toBe(true)
    expect(grupo.children.filter((hijo) => hijo === cpu.modelo)).toHaveLength(1)

    asentar(montaje)
    expect(grupo.children).toContain(cpu.modelo)
    expect(cpu.modelo.position.z).toBeCloseTo(0.42, 6)
    expect(liberados).not.toContain(cpu.modelo)
  })

  test('la unidad que no cabe no se dibuja ni se cuenta, y reaparece al liberar sitio', () => {
    const { grupo, montaje, liberados, cables } = banco()
    const chica = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')
    const grande = pieza('storage', { tipo: 'sata', indice: 1 }, 'ssd_sata_25')
    const unidadChica = cargadoConMedidas(chica, 'unidad_25', 8, 8)
    const unidadGrande = cargadoConMedidas(grande, 'unidad_grande', 36, 18)

    montaje.agregar([unidadChica])
    asentar(montaje)
    expect(grupo.children).toContain(unidadChica.modelo)

    // Las dos huellas no caben juntas: el reparto solo admite la grande.
    montaje.agregar([unidadGrande])
    expect(montaje.presentes().has(identificadorPieza(chica))).toBe(false)
    expect(montaje.presentes().has(identificadorPieza(grande))).toBe(true)
    expect(grupo.children).not.toContain(unidadChica.modelo)
    expect(montaje.enEscena().has(identificadorPieza(chica))).toBe(true)
    expect(liberados).not.toContain(unidadChica.modelo)
    expect(montaje.resumen([chica, grande]).bahias).toEqual({
      total: 2,
      colocadas: 1,
      sinColocar: 1,
    })
    expect(cablesDe(grupo)?.visible).toBe(false)

    asentar(montaje)
    expect(cables.construidos.at(-1)).toEqual([identificadorPieza(grande)])
    expect(
      avisoRepresentacion('unidades', montaje.resumen([chica, grande]).bahias),
    ).toBe('Se dibujan 1 de 2 unidades. La representación está incompleta.')

    // Al retirar la grande, el sitio libre reincorpora la chica sin recargarla.
    montaje.retirar([chica])
    asentar(montaje)
    expect(montaje.presentes().has(identificadorPieza(chica))).toBe(true)
    expect(montaje.presentes().has(identificadorPieza(grande))).toBe(false)
    expect(grupo.children.filter((hijo) => hijo === unidadChica.modelo)).toHaveLength(1)
    expect(liberados).not.toContain(unidadChica.modelo)
    expect(liberados.filter((objeto) => objeto === unidadGrande.modelo)).toHaveLength(1)
    expect(montaje.resumen([chica]).bahias).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })
  })

  test('sin animaciones el reparto también excluye la que no cabe y la recupera al liberar sitio', () => {
    const { grupo, montaje, liberados } = banco({ animaciones: false })
    const chica = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')
    const grande = pieza('storage', { tipo: 'sata', indice: 1 }, 'ssd_sata_25')
    const unidadChica = cargadoConMedidas(chica, 'unidad_25', 8, 8)
    const unidadGrande = cargadoConMedidas(grande, 'unidad_grande', 36, 18)

    montaje.agregar([unidadChica, unidadGrande])
    expect(montaje.presentes().has(identificadorPieza(chica))).toBe(false)
    expect(montaje.presentes().has(identificadorPieza(grande))).toBe(true)
    expect(grupo.children).not.toContain(unidadChica.modelo)
    expect(montaje.resumen([chica, grande]).bahias).toEqual({
      total: 2,
      colocadas: 1,
      sinColocar: 1,
    })

    montaje.retirar([chica])
    expect(montaje.presentes().has(identificadorPieza(chica))).toBe(true)
    expect(montaje.presentes().has(identificadorPieza(grande))).toBe(false)
    expect(grupo.children).toContain(unidadChica.modelo)
    expect(liberados).not.toContain(unidadChica.modelo)
    expect(montaje.resumen([chica]).bahias).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })
  })

  test('una pieza que vuelve mientras sale solo se reincorpora si el reparto le da sitio', () => {
    const { grupo, montaje, liberados } = banco()
    const chica = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')
    const grande = pieza('storage', { tipo: 'sata', indice: 1 }, 'ssd_sata_25')
    const unidadChica = cargadoConMedidas(chica, 'unidad_25', 8, 8)
    const unidadGrande = cargadoConMedidas(grande, 'unidad_grande', 36, 18)

    montaje.agregar([unidadChica])
    montaje.retirar([chica])
    asentar(montaje)

    // La chica empieza a salir y, mientras sigue en escena, llega la grande.
    montaje.retirar([])
    montaje.actualizar(DURACION_SALIDA / 3)
    expect(montaje.enEscena().has(identificadorPieza(chica))).toBe(true)
    montaje.retirar([grande])
    montaje.agregar([unidadGrande])

    // Vuelve al objetivo antes de terminar la salida, pero no hay sitio: no se
    // declara colocada ni se duplica; queda retenida para cuando lo haya.
    montaje.retirar([chica, grande])
    expect(montaje.presentes().has(identificadorPieza(chica))).toBe(false)
    expect(montaje.presentes().has(identificadorPieza(grande))).toBe(true)
    expect(grupo.children.filter((hijo) => hijo === unidadChica.modelo)).toHaveLength(0)
    expect(montaje.resumen([chica, grande]).bahias).toEqual({
      total: 2,
      colocadas: 1,
      sinColocar: 1,
    })
    asentar(montaje)
    expect(liberados).not.toContain(unidadChica.modelo)

    // Al retirar la grande, la chica retenida ocupa el sitio libre.
    montaje.retirar([chica])
    asentar(montaje)
    expect(montaje.presentes().has(identificadorPieza(chica))).toBe(true)
    expect(grupo.children.filter((hijo) => hijo === unidadChica.modelo)).toHaveLength(1)
    expect(liberados).not.toContain(unidadChica.modelo)
  })

  test('altas y bajas rápidas de unidades con y sin sitio no duplican ni dejan cables de rechazadas', () => {
    const { grupo, montaje, liberados, cables } = banco()
    const chica = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')
    const grande = pieza('storage', { tipo: 'sata', indice: 1 }, 'ssd_sata_25')
    const unidadChica = cargadoConMedidas(chica, 'unidad_25', 8, 8)

    montaje.agregar([unidadChica])
    asentar(montaje)

    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      const unidadGrande = cargadoConMedidas(grande, `unidad_grande_${vuelta}`, 36, 18)
      montaje.agregar([unidadGrande])
      expect(grupo.children.filter((hijo) => hijo.name.startsWith('unidad_grande'))).toHaveLength(1)
      expect(montaje.presentes().has(identificadorPieza(chica))).toBe(false)
      expect(montaje.presentes().has(identificadorPieza(grande))).toBe(true)

      montaje.retirar([chica])
      expect(montaje.presentes().has(identificadorPieza(chica))).toBe(true)
      asentar(montaje)
      expect(montaje.presentes().has(identificadorPieza(grande))).toBe(false)
      expect(grupo.children.filter((hijo) => hijo.name === 'unidad_25')).toHaveLength(1)
      expect(cables.construidos.at(-1)).toEqual([identificadorPieza(chica)])
      expect(liberados.filter((objeto) => objeto === unidadGrande.modelo)).toHaveLength(1)
    }
  })

  test('los cables no quedan flotando: se ocultan al moverse y se rehacen al asentar', () => {
    const { grupo, montaje, cables } = banco()
    const gpu = cargado(GPU, 'gpu')
    const fuente = cargado(FUENTE, 'fuente')
    montaje.agregar([gpu, fuente])

    const cablesDurante = cablesDe(grupo)
    expect(cablesDurante).toBeDefined()
    expect(cablesDurante?.visible).toBe(false)
    expect(cablesDurante?.parent).toBe(grupo)

    asentar(montaje)
    expect(cablesDe(grupo)?.visible).toBe(true)

    montaje.retirar([FUENTE])
    expect(cablesDe(grupo)?.visible).toBe(false)
    asentar(montaje)
    const despues = cablesDe(grupo)
    expect(despues?.visible).toBe(true)
    expect(cables.construidos.at(-1)).toEqual([identificadorPieza(FUENTE)])

    // Sin piezas cableables no queda ningún grupo de cables.
    montaje.retirar([])
    asentar(montaje)
    expect(cablesDe(grupo)).toBeUndefined()
  })

  test('alternar la GPU varias veces deja un único grupo de cables con el estado final', () => {
    const { grupo, montaje, cables } = banco()
    const fuente = cargado(FUENTE, 'fuente')
    montaje.agregar([fuente])
    asentar(montaje)

    let gpu = cargado(GPU, 'gpu')
    montaje.agregar([gpu])
    montaje.actualizar(0.03)
    montaje.retirar([FUENTE])
    montaje.actualizar(0.02)
    gpu = cargado(GPU, 'gpu_2')
    montaje.agregar([gpu])
    asentar(montaje)

    const grupos = grupo.children.filter((hijo) => hijo.name === 'cables_falsos')
    expect(grupos.length).toBe(1)
    expect(cables.construidos.at(-1)).toEqual([
      identificadorPieza(FUENTE),
      identificadorPieza(GPU),
    ])
  })
})

describe('cables bajo demanda (4.7)', () => {
  const APAGADOS = controlesIniciales(false)

  test('el perfil bajo no construye cables y activarlos los crea con las piezas actuales', () => {
    const { grupo, montaje, cables } = banco()
    montaje.aplicarControles(APAGADOS, null)
    montaje.agregar([cargado(FUENTE, 'fuente')])
    asentar(montaje)

    expect(cablesDe(grupo)).toBeUndefined()
    expect(cables.construidos).toHaveLength(0)

    montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(cablesDe(grupo)).toBeDefined()
    expect(cablesDe(grupo)?.visible).toBe(true)
    expect(cables.construidos.at(-1)).toEqual([identificadorPieza(FUENTE)])
  })

  test('desactivar los cables libera el grupo una vez y reactivarlos lo reconstruye', () => {
    const { grupo, montaje, liberados, cables } = banco({ animaciones: false })
    montaje.agregar([cargado(FUENTE, 'fuente')])
    const primero = cablesDe(grupo)
    expect(primero).toBeDefined()

    montaje.aplicarControles(APAGADOS, null)
    expect(cablesDe(grupo)).toBeUndefined()
    expect(liberados.filter((objeto) => objeto === primero)).toHaveLength(1)

    montaje.aplicarControles(CONTROLES_INICIALES, null)
    const segundo = cablesDe(grupo)
    expect(segundo).toBeDefined()
    expect(segundo).not.toBe(primero)
    expect(cables.construidos).toHaveLength(2)
  })

  test('activar los cables durante una entrada espera al asentado y los muestra', () => {
    const { grupo, montaje, cables } = banco()
    montaje.aplicarControles(APAGADOS, null)
    montaje.agregar([cargado(FUENTE, 'fuente')])
    expect(cablesDe(grupo)).toBeUndefined()

    // La pieza todavía se mueve: no se trazan cables sobre un conector móvil.
    montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(cablesDe(grupo)).toBeUndefined()

    asentar(montaje)
    expect(cables.construidos).toHaveLength(1)
    expect(cablesDe(grupo)?.visible).toBe(true)
  })

  test('con los cables apagados, cambiar las piezas no los construye', () => {
    const { grupo, montaje, cables } = banco({ animaciones: false })
    montaje.aplicarControles(APAGADOS, null)
    montaje.agregar([cargado(FUENTE, 'fuente')])
    montaje.agregar([cargado(GPU, 'gpu')])
    montaje.retirar([FUENTE])

    expect(cables.construidos).toHaveLength(0)
    expect(cablesDe(grupo)).toBeUndefined()
  })

  test('desmontar con cables activos libera el grupo una vez y no lo reconstruye', () => {
    const { grupo, montaje, liberados } = banco({ animaciones: false })
    montaje.agregar([cargado(FUENTE, 'fuente')])
    const generado = cablesDe(grupo)
    expect(generado).toBeDefined()

    montaje.desmontar()
    expect(liberados.filter((objeto) => objeto === generado)).toHaveLength(1)
    expect(cablesDe(grupo)).toBeUndefined()
    expect(montaje.actualizar(0.1)).toBe(false)
    expect(cablesDe(grupo)).toBeUndefined()
  })
})

describe('accesibilidad y mecanismos (4.4)', () => {
  test('quitar el CPU reajusta el cooler que sigue montado', () => {
    const { montaje } = banco()
    const placa = cargado(PLACA, 'placa')
    const cpu = cargado(CPU, 'cpu')
    const cooler = cargado(
      pieza('cooler', { tipo: 'cpu' }, 'cooler_air'),
      'cooler',
    )
    montaje.agregar([placa, cpu, cooler])
    asentar(montaje)
    const alturaConCpu = cooler.modelo.position.z

    montaje.retirar([placa.pieza, cooler.pieza])
    expect(montaje.presentes().size).toBe(2)
    asentar(montaje)
    expect(cooler.modelo.position.z).toBeLessThan(alturaConCpu - 1)
  })

  test('desactivar animaciones coloca y retira en el acto', () => {
    const { grupo, montaje, liberados } = banco({ animaciones: false })
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])
    expect(cpu.modelo.position.z).toBeCloseTo(0.42, 6)
    expect(cablesDe(grupo)?.visible).toBe(true)

    montaje.retirar([])
    expect(grupo.children).not.toContain(cpu.modelo)
    expect(liberados).toContain(cpu.modelo)
  })

  test('desactivar a mitad de una entrada la asienta sin dejar piezas a medias', () => {
    const { grupo, montaje } = banco()
    const cpu = cargado(CPU, 'cpu')
    montaje.agregar([cpu])
    montaje.actualizar(DURACION_ENTRADA / 3)
    expect(cpu.modelo.position.z).toBeGreaterThan(0.43)

    montaje.configurarAnimaciones(false)
    expect(cpu.modelo.position.z).toBeCloseTo(0.42, 6)
    expect(cablesDe(grupo)?.visible).toBe(true)
    expect(montaje.actualizar(0.1)).toBe(false)
  })

  test('despiece durante salida no acumula desplazamiento al alternar controles', () => {
    const { montaje } = banco()
    const gpu = cargado({ ...GPU, componenteId: 7 }, 'gpu')
    montaje.agregar([gpu])
    asentar(montaje)
    montaje.aplicarControles({ vidrio: true, cables: true, ventiladores: true, rgb: true, giroAutomatico: false, vista: 'despiece' }, 7)
    montaje.actualizar(0.08)
    montaje.retirar([])
    montaje.aplicarControles({ vidrio: false, cables: false, ventiladores: true, rgb: true, giroAutomatico: false, vista: 'despiece' }, 7)
    const z = gpu.modelo.position.z
    montaje.aplicarControles({ vidrio: true, cables: true, ventiladores: true, rgb: true, giroAutomatico: false, vista: 'despiece' }, 7)
    expect(gpu.modelo.position.z).toBeCloseTo(z, 6)
  })

  test('seleccionables incluye piezas ocultas por pieza sola', () => {
    const { montaje } = banco({ animaciones: false })
    montaje.agregar([cargado({ ...GPU, componenteId: 7 }, 'gpu'), cargado({ ...CPU, componenteId: 8 }, 'cpu')])
    montaje.aplicarControles({ vidrio: true, cables: true, ventiladores: true, rgb: true, giroAutomatico: false, vista: 'pieza' }, 7)
    expect(montaje.seleccionables()).toEqual([7, 8])
  })

  test('desactivar animaciones durante despiece asienta mecanismos al factor final', () => {
    const { montaje } = banco()
    const placa = cargado(PLACA, 'placa')
    const tapa = new THREE.Group()
    tapa.name = 'socket_load_plate'
    placa.modelo.add(tapa)
    montaje.agregar([placa])
    asentar(montaje)
    montaje.aplicarControles({ vidrio: true, cables: true, ventiladores: true, rgb: true, giroAutomatico: false, vista: 'despiece' }, null)
    montaje.configurarAnimaciones(false)
    expect(tapa.rotation.x).toBeLessThan(0)
  })

  test('sin animaciones el despiece abre y cierra los mecanismos en ambos sentidos', () => {
    const { montaje } = banco({ animaciones: false })
    const placa = cargado(PLACA, 'placa')
    const palanca = new THREE.Group()
    palanca.name = 'socket_lever'
    const tapa = new THREE.Group()
    tapa.name = 'socket_load_plate'
    const seguro = new THREE.Group()
    seguro.name = 'ram_latch_0'
    const seguroB = new THREE.Group()
    seguroB.name = 'ram_latch_b0'
    placa.modelo.add(palanca, tapa, seguro, seguroB)
    montaje.agregar([placa])

    const despiece = elegirVistaMontaje(CONTROLES_INICIALES, 'despiece')
    montaje.aplicarControles(despiece, null)
    expect(palanca.rotation.x).toBeLessThan(0)
    expect(tapa.rotation.x).toBeLessThan(0)
    expect(seguro.rotation.x).toBeLessThan(0)
    expect(seguroB.rotation.x).toBeGreaterThan(0)

    // Repetir el mismo estado no suma otro giro: los mecanismos son absolutos.
    const abierta = palanca.rotation.x
    montaje.aplicarControles(despiece, null)
    expect(palanca.rotation.x).toBe(abierta)

    montaje.aplicarControles(CONTROLES_INICIALES, null)
    expect(palanca.rotation.x).toBe(0)
    expect(tapa.rotation.x).toBe(0)
    expect(seguro.rotation.x).toBe(0)
    expect(seguroB.rotation.x).toBe(0)
  })

  test('alternar controles durante el despiece no acumula separación', () => {
    const { montaje } = banco()
    const gpu = cargado({ ...GPU, componenteId: 7 }, 'gpu')
    montaje.agregar([gpu])
    asentar(montaje)
    montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      7,
    )
    montaje.actualizar(0.12)
    const z = gpu.modelo.position.z
    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      montaje.aplicarControles(
        { ...elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'), cables: false, vidrio: false },
        7,
      )
      montaje.aplicarControles(
        elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
        7,
      )
    }
    expect(gpu.modelo.position.z).toBeCloseTo(z, 6)
  })

  test('quitar una pieza en despiece arranca desde su pose separada sin salto', () => {
    const { montaje } = banco()
    const gpu = cargado({ ...GPU, componenteId: 7 }, 'gpu')
    montaje.agregar([gpu])
    asentar(montaje)
    montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    asentar(montaje)
    const separada = gpu.modelo.position.clone()
    montaje.retirar([])
    // El primer cuadro de la salida parte de lo que ya estaba dibujado.
    expect(gpu.modelo.position.toArray()).toEqual(separada.toArray())
    montaje.actualizar(0.1)
    const durante = gpu.modelo.position.z
    expect(durante).toBeGreaterThan(separada.z)
    expect(durante).toBeLessThan(separada.z + 12)
  })

  test('desactivar animaciones volviendo del despiece devuelve la pose base', () => {
    const { montaje } = banco()
    const gpu = cargado({ ...GPU, componenteId: 7 }, 'gpu')
    const placa = cargado(PLACA, 'placa')
    const tapa = new THREE.Group()
    tapa.name = 'socket_load_plate'
    placa.modelo.add(tapa)
    montaje.agregar([gpu, placa])
    asentar(montaje)
    const base = gpu.modelo.position.clone()
    montaje.aplicarControles(
      elegirVistaMontaje(CONTROLES_INICIALES, 'despiece'),
      null,
    )
    asentar(montaje)
    expect(gpu.modelo.position.z).toBeCloseTo(base.z + 12, 6)
    expect(tapa.rotation.x).toBeLessThan(0)

    montaje.aplicarControles(CONTROLES_INICIALES, null)
    montaje.configurarAnimaciones(false)
    expect(gpu.modelo.position.toArray()).toEqual(base.toArray())
    expect(tapa.rotation.x).toBe(0)
  })

  test('la palanca del socket y los seguros de RAM se abren y vuelven a cerrar', () => {
    const { montaje } = banco()
    const placa = cargado(PLACA, 'placa')
    const palanca = new THREE.Group()
    palanca.name = 'socket_lever'
    const tapa = new THREE.Group()
    tapa.name = 'socket_load_plate'
    const seguro = new THREE.Group()
    seguro.name = 'ram_latch_0'
    const seguroB = new THREE.Group()
    seguroB.name = 'ram_latch_b0'
    placa.modelo.add(palanca, tapa, seguro, seguroB)
    montaje.agregar([placa])
    asentar(montaje)

    montaje.agregar([cargado(CPU, 'cpu')])
    montaje.actualizar(0.08)
    expect(palanca.rotation.x).toBeLessThan(0)
    expect(tapa.rotation.x).toBeLessThan(0)
    asentar(montaje)
    expect(palanca.rotation.x).toBe(0)
    expect(tapa.rotation.x).toBe(0)

    montaje.agregar([cargado(RAM, 'ram')])
    montaje.actualizar(0.08)
    expect(seguro.rotation.x).toBeLessThan(0)
    expect(seguroB.rotation.x).toBeGreaterThan(0)
    asentar(montaje)
    expect(seguro.rotation.x).toBe(0)
    expect(seguroB.rotation.x).toBe(0)

    // El CPU sale con la palanca abierta.
    montaje.retirar([PLACA, RAM])
    montaje.actualizar(0.08)
    expect(palanca.rotation.x).toBeLessThan(0)
    asentar(montaje)
    expect(palanca.rotation.x).toBe(0)

    // La RAM sale con sus seguros abiertos.
    montaje.retirar([PLACA])
    montaje.actualizar(0.08)
    expect(seguro.rotation.x).toBeLessThan(0)
    expect(seguroB.rotation.x).toBeGreaterThan(0)
    asentar(montaje)
    expect(seguro.rotation.x).toBe(0)
    expect(seguroB.rotation.x).toBe(0)
  })
})

describe('encuadre con carga diferida (4.4)', () => {
  const GABINETE = pieza('case', { tipo: 'gabinete' }, 'case_midtower')

  interface BancoCaja {
    grupo: THREE.Group
    montaje: MontajeAnimado
    eventos: string[]
    liberados: THREE.Object3D[]
  }

  function bancoConCaja(): BancoCaja {
    const grupo = new THREE.Group()
    const eventos: string[] = []
    const liberados: THREE.Object3D[] = []
    const montaje = crearMontajeAnimado({
      grupo,
      liberar: (objeto) => liberados.push(objeto),
      alColocar: () => eventos.push('colocar'),
      alAsentar: () => eventos.push('asentar'),
    })
    return { grupo, montaje, eventos, liberados }
  }

  test('la caja se mide de nuevo cuando el gabinete llega al final', () => {
    const grupo = new THREE.Group()
    const tamanos: number[] = []
    const montaje = crearMontajeAnimado({
      grupo,
      liberar: () => {},
      alColocar: () => {
        const tamano = new THREE.Box3().setFromObject(grupo).getSize(new THREE.Vector3())
        tamanos.push(tamano.y)
      },
    })

    montaje.agregar([cargado(CPU, 'cpu')])
    asentar(montaje)
    const sinGabinete = tamanos.at(-1)
    expect(sinGabinete).toBeDefined()

    // El gabinete real mide mucho más que el cubo falso de las piezas.
    const gabinete = cargado(GABINETE, 'gabinete')
    gabinete.modelo.clear()
    gabinete.modelo.add(
      new THREE.Mesh(new THREE.BoxGeometry(50, 60, 25), new THREE.MeshBasicMaterial()),
    )
    montaje.agregar([gabinete])

    expect(tamanos).toHaveLength(2)
    expect(tamanos[1]!).toBeGreaterThan((sinGabinete ?? 0) + 20)
  })

  test('cada lote avisa al colocar, aunque llegue en orden inverso', () => {
    const { montaje, eventos } = bancoConCaja()
    montaje.agregar([cargado(CPU, 'cpu')])
    asentar(montaje)
    expect(eventos.filter((evento) => evento === 'colocar')).toHaveLength(1)

    montaje.agregar([cargado(GABINETE, 'gabinete')])
    expect(eventos.filter((evento) => evento === 'colocar')).toHaveLength(2)
    montaje.agregar([cargado(PLACA, 'placa')])
    expect(eventos.filter((evento) => evento === 'colocar')).toHaveLength(3)
  })

  test('al terminar una salida avisa una sola vez que la escena se asentó', () => {
    const { grupo, montaje, eventos } = bancoConCaja()
    montaje.agregar([cargado(GABINETE, 'gabinete')])
    asentar(montaje)
    eventos.length = 0

    montaje.retirar([])
    // La salida está en curso: la caja todavía incluye el gabinete.
    expect(eventos).toEqual([])

    asentar(montaje)
    expect(eventos).toEqual(['asentar'])
    expect(grupo.children).toHaveLength(0)
    expect(montaje.actualizar(0.1)).toBe(false)
    expect(eventos).toEqual(['asentar'])
  })

  test('los oyentes de asentado avisan y se pueden dar de baja', () => {
    const { montaje } = bancoConCaja()
    let avisos = 0
    const baja = montaje.suscribirAsentado(() => {
      avisos += 1
    })

    montaje.agregar([cargado(GABINETE, 'gabinete')])
    asentar(montaje)
    expect(avisos).toBeGreaterThan(0)

    baja()
    const antes = avisos
    montaje.agregar([cargado(CPU, 'cpu')])
    asentar(montaje)
    expect(avisos).toBe(antes)
  })

  test('desmontar libera una vez, deja la escena vacía y no vuelve a avisar', () => {
    const { grupo, montaje, eventos, liberados } = bancoConCaja()
    const gabinete = cargado(GABINETE, 'gabinete')
    montaje.agregar([gabinete])
    asentar(montaje)
    const avisos = eventos.length

    montaje.desmontar()

    expect(liberados.filter((objeto) => objeto === gabinete.modelo)).toHaveLength(1)
    expect(grupo.children).toHaveLength(0)
    expect(montaje.actualizar(0.1)).toBe(false)
    expect(eventos).toHaveLength(avisos)
  })
})

describe('datos actualizados sin recargar (4.5)', () => {
  const GPU_ID: PiezaEnVisor = {
    categoria: 'gpu',
    clave: 'gpu_nvidia',
    anclaje: { tipo: 'gpu' },
    componenteId: 7,
  }

  test('el informe y las medidas nuevos se aplican al modelo ya montado', () => {
    const { grupo, montaje, liberados } = banco({ animaciones: false })
    const gpu = cargado(GPU_ID, 'gpu')
    gpu.modelo.userData.length_mm = 320
    montaje.retirar([GPU_ID])
    montaje.agregar([gpu])
    expect(gpu.modelo.scale.x).toBeCloseTo(1, 6)

    // Llegan las medidas del catálogo: se escalan sin volver a cargar.
    const conMedidas: PiezaEnVisor = {
      ...GPU_ID,
      dimensiones: { gpuLengthMm: 400 },
      resaltado: true,
    }
    montaje.retirar([conMedidas])
    expect(montaje.presentes().has(identificadorPieza(GPU_ID))).toBe(true)
    expect(grupo.children).toContain(gpu.modelo)
    expect(gpu.modelo.scale.x).toBeCloseTo(400 / 320, 6)
    expect(gpu.modelo.getObjectByName('resaltado_incompatible')).toBeDefined()
    expect(liberados).not.toContain(gpu.modelo)

    // Llega el informe del validador: quita el resaltado y desplaza la GPU.
    const conExceso: PiezaEnVisor = { ...conMedidas, resaltado: false, excesoGpuMm: 25 }
    montaje.retirar([conExceso])
    expect(gpu.modelo.getObjectByName('resaltado_incompatible')).toBeUndefined()
    expect(Number.isFinite(gpu.modelo.position.x)).toBe(true)
    expect(liberados).not.toContain(gpu.modelo)
  })

  test('cambiar de producto en el mismo anclaje reemplaza la instancia', () => {
    const { grupo, montaje, liberados } = banco({ animaciones: false })
    const primera = GPU_ID
    const segunda: PiezaEnVisor = { ...GPU_ID, componenteId: 8 }
    const modeloPrimera = cargado(primera, 'gpu_7')
    montaje.retirar([primera])
    montaje.agregar([modeloPrimera])

    montaje.retirar([segunda])
    expect(montaje.presentes().has(identificadorPieza(primera))).toBe(false)
    expect(grupo.children).not.toContain(modeloPrimera.modelo)
    expect(liberados).toContain(modeloPrimera.modelo)

    montaje.agregar([cargado(segunda, 'gpu_8')])
    expect(montaje.presentes().has(identificadorPieza(segunda))).toBe(true)
  })

  test('seleccionables no repite el componente de varias unidades iguales', () => {
    const { montaje } = banco({ animaciones: false })
    const modulo = (ranura: number): PiezaEnVisor => ({
      categoria: 'memory',
      clave: 'ram_rgb',
      anclaje: { tipo: 'ram', ranura },
      componenteId: 3,
    })
    montaje.agregar([cargado(GPU_ID, 'gpu'), cargado(modulo(1), 'ram_1'), cargado(modulo(3), 'ram_3')])

    expect(montaje.seleccionables()).toEqual([7, 3])
  })
})

describe('resumen por identidad (4.4)', () => {
  const tarjeta = (indice: number): PiezaEnVisor =>
    pieza('storage', { tipo: 'm2', indice }, 'ssd_m2_nvme')

  test('la misma identidad repetida en el objetivo cuenta una sola vez', () => {
    const { montaje } = banco({ animaciones: false })
    const unica = tarjeta(0)
    montaje.agregar([cargado(unica, 'm2')])

    const resumen = montaje.resumen([unica, unica])
    expect(resumen.tarjetas).toEqual({ total: 1, colocadas: 1, sinColocar: 0 })
    expect(resumen.admitidas).toEqual(new Set([identificadorPieza(unica)]))
    expect(resumen.rechazadas.size).toBe(0)
    expect(avisoRepresentacion('tarjetas', resumen.tarjetas)).toBeNull()
  })

  test('las mismas claves con anclajes distintos son instancias separadas', () => {
    const { montaje } = banco({ animaciones: false })
    const primera = tarjeta(0)
    const segunda = tarjeta(1)
    montaje.agregar([cargado(primera, 'm2_0'), cargado(segunda, 'm2_1')])

    // Repetir la primera en el objetivo no borra la segunda ni infla el total.
    const resumen = montaje.resumen([primera, segunda, primera])
    expect(montaje.presentes().has(identificadorPieza(segunda))).toBe(true)
    expect(resumen.tarjetas).toEqual({ total: 2, colocadas: 2, sinColocar: 0 })
    expect(resumen.admitidas).toEqual(
      new Set([identificadorPieza(primera), identificadorPieza(segunda)]),
    )
    expect(resumen.rechazadas.size).toBe(0)
  })

  test('las pendientes de cargar cuentan por identidad y avisan lo que falta', () => {
    const { montaje } = banco({ animaciones: false })
    const pendiente = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')

    const resumen = montaje.resumen([pendiente, pendiente])
    expect(resumen.bahias).toEqual({ total: 1, colocadas: 0, sinColocar: 1 })
    expect(resumen.admitidas.size).toBe(0)
    expect(resumen.rechazadas).toEqual(new Set([identificadorPieza(pendiente)]))
    expect(avisoRepresentacion('unidades', resumen.bahias)).toBe(
      'Se dibujan 0 de 1 unidades. La representación está incompleta.',
    )
  })

  test('un rechazo real no se multiplica por repetir la pieza en el objetivo', () => {
    const { montaje } = banco({ animaciones: false })
    const chica = pieza('storage', { tipo: 'sata', indice: 0 }, 'ssd_sata_25')
    const grande = pieza('storage', { tipo: 'sata', indice: 1 }, 'ssd_sata_25')
    montaje.agregar([
      cargadoConMedidas(chica, 'unidad_25', 8, 8),
      cargadoConMedidas(grande, 'unidad_grande', 36, 18),
    ])

    const resumen = montaje.resumen([chica, chica, grande, grande])
    expect(resumen.bahias).toEqual({ total: 2, colocadas: 1, sinColocar: 1 })
    expect(resumen.admitidas).toEqual(new Set([identificadorPieza(grande)]))
    expect(resumen.rechazadas).toEqual(new Set([identificadorPieza(chica)]))
    expect(avisoRepresentacion('unidades', resumen.bahias)).toBe(
      'Se dibujan 1 de 2 unidades. La representación está incompleta.',
    )
    // La rechazada sigue retenida: no cuenta como colocada ni se libera.
    expect(montaje.enEscena().has(identificadorPieza(chica))).toBe(true)
  })

  test('el resumen se actualiza al agregar y retirar sin inflar por repeticiones', () => {
    const { montaje } = banco({ animaciones: false })
    const primera = tarjeta(0)
    const segunda = tarjeta(1)
    montaje.agregar([cargado(primera, 'm2_0')])
    expect(montaje.resumen([primera, primera]).tarjetas).toEqual({
      total: 1,
      colocadas: 1,
      sinColocar: 0,
    })

    montaje.agregar([cargado(segunda, 'm2_1')])
    expect(montaje.resumen([primera, segunda, segunda]).tarjetas).toEqual({
      total: 2,
      colocadas: 2,
      sinColocar: 0,
    })

    montaje.retirar([segunda])
    expect(montaje.resumen([primera, segunda, primera]).tarjetas).toEqual({
      total: 2,
      colocadas: 1,
      sinColocar: 1,
    })
    expect(avisoRepresentacion('tarjetas', montaje.resumen([primera, segunda]).tarjetas)).toBe(
      'Se dibujan 1 de 2 tarjetas. La representación está incompleta.',
    )
  })
})
