/**
 * Medidas reales que escalan los modelos 3D (spec 4.5).
 *
 * Los datos salen del catálogo de la API: longitud de GPU, formato de placa y
 * tamaño de radiador. El paquete de modelos expone sus medidas nominales en
 * `userData`; aquí solo se calcula el factor entre la medida real y la del
 * modelo. El visor no decide compatibilidad: una medida ausente deja el modelo
 * como está.
 *
 * Solo se importa desde el visor de cliente (`visor-3d.tsx`); nunca en SSR.
 */
import type * as THREE from 'three'
import type { Categoria } from '../lib/categories'

/** Medidas del catálogo que afectan a la escala de la pieza. */
export interface MedidasPieza {
  /** Longitud real de la GPU en milímetros. */
  gpuLengthMm?: number | null
  /** Formato real de la placa: ATX, Micro-ATX, Mini-ITX… */
  motherboardFormFactor?: string | null
  /** Tamaño real del radiador del cooler líquido en milímetros. */
  radiatorMm?: number | null
}

/** Medidas nominales de los formatos de placa que modela el paquete. */
const DIMENSIONES_FORMATO: Record<string, readonly [number, number]> = {
  atx: [244, 305],
  microatx: [244, 244],
  matx: [244, 244],
  miniatx: [170, 170],
  miniitx: [170, 170],
  itx: [170, 170],
}

const FACTOR_MINIMO = 0.25
const FACTOR_MAXIMO = 3

/** Medida positiva y finita, o `null` si la fuente no la declara. */
function medida(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : null
}

/** Texto no vacío, o `null`. */
function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null
}

/** Clave normalizada de un formato de placa. */
function claveFormato(formato: string): string {
  return formato
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

/**
 * Dimensiones nominales (ancho, alto) de un formato de placa, en milímetros.
 * Un formato desconocido devuelve `null`: no se inventa una medida.
 */
export function dimensionesFormatoPlaca(
  formato: string | null | undefined,
): readonly [number, number] | null {
  const valor = texto(formato)
  if (valor === null) return null
  return DIMENSIONES_FORMATO[claveFormato(valor)] ?? null
}

/**
 * Factor entre la medida real y la del modelo. Sin datos válidos devuelve 1;
 * se acota para que un dato corrupto no deforme la escena sin límite.
 */
export function factorEscala(
  objetivoMm: number | null | undefined,
  modeloMm: number | null | undefined,
): number {
  const objetivo = medida(objetivoMm)
  const actual = medida(modeloMm)
  if (objetivo === null || actual === null) return 1
  return Math.min(Math.max(objetivo / actual, FACTOR_MINIMO), FACTOR_MAXIMO)
}

/**
 * Medidas del visor a partir de las especificaciones que publica la API.
 * Cada categoría toma solo los campos que le corresponden.
 */
export function medidasDeEspecificaciones(
  categoria: Categoria,
  especificaciones: unknown,
): MedidasPieza {
  const datos =
    typeof especificaciones === 'object' && especificaciones !== null
      ? (especificaciones as Record<string, unknown>)
      : {}
  switch (categoria) {
    case 'gpu':
      return { gpuLengthMm: medida(datos['length_mm']) }
    case 'motherboard':
      return { motherboardFormFactor: texto(datos['form_factor']) }
    case 'cooler':
      return { radiatorMm: medida(datos['radiator_size_mm']) }
    default:
      return {}
  }
}

interface BaseEscala {
  x: number
  y: number
  z: number
}

/** Escala original del modelo; se captura una vez y no se acumula. */
function escalaBase(modelo: THREE.Object3D): BaseEscala {
  const datos = modelo.userData as { escalaBaseDimensiones?: BaseEscala }
  if (
    datos.escalaBaseDimensiones !== undefined &&
    Number.isFinite(datos.escalaBaseDimensiones.x) &&
    Number.isFinite(datos.escalaBaseDimensiones.y) &&
    Number.isFinite(datos.escalaBaseDimensiones.z)
  ) {
    return datos.escalaBaseDimensiones
  }
  const base: BaseEscala = {
    x: modelo.scale.x,
    y: modelo.scale.y,
    z: modelo.scale.z,
  }
  datos.escalaBaseDimensiones = base
  return base
}

/** Aplica una escala absoluta sobre la escala original del modelo. */
function escalar(
  modelo: THREE.Object3D,
  factorX: number,
  factorY: number,
  factorZ: number,
): void {
  const base = escalaBase(modelo)
  modelo.scale.set(base.x * factorX, base.y * factorY, base.z * factorZ)
}

/** Grupo del radiador dentro de un cooler líquido, si el modelo lo expone. */
function grupoRadiador(modelo: THREE.Object3D): THREE.Object3D | null {
  let encontrado: THREE.Object3D | null = null
  modelo.traverse((nodo) => {
    if (encontrado === null && nodo !== modelo && nodo.name.startsWith('radiator_')) {
      encontrado = nodo
    }
  })
  return encontrado
}

interface BaseRadiador {
  x: number
  escalaX: number
}

/**
 * Alarga el radiador sin deformar los ventiladores.
 *
 * Se escalan solo el núcleo y los rieles; tapas, racores y ventiladores se
 * desplazan a su nueva posición. El resto del modelo (bomba y tubos) conserva
 * su sitio. El paquete solo construye el radiador de 240 mm; este ajuste cubre
 * los tamaños mayores que declara el catálogo.
 */
function escalarRadiador(radiador: THREE.Object3D, factor: number): void {
  const datos = radiador.userData as { basesRadiador?: BaseRadiador[] }
  if (datos.basesRadiador === undefined) {
    datos.basesRadiador = radiador.children.map((hijo) => ({
      x: hijo.position.x,
      escalaX: hijo.scale.x,
    }))
  }
  radiador.children.forEach((hijo, indice) => {
    const base = datos.basesRadiador?.[indice]
    if (base === undefined) return
    hijo.position.x = base.x * factor
    const estira = hijo.name === 'radiator_core' || hijo.name === 'side_rail'
    hijo.scale.x = base.escalaX * (estira ? factor : 1)
  })
}

/**
 * Aplica las medidas reales al modelo cargado.
 *
 * - Placa: escala ancho y alto al formato real; el grosor no cambia.
 * - GPU: escala la longitud (eje X del paquete) y conserva alto y grosor.
 * - Cooler líquido: alarga el radiador al tamaño real.
 *
 * Sin medida válida se vuelve a la escala original, así cambiar de pieza no
 * deja el modelo deformado.
 */
export function aplicarDimensiones(
  modelo: THREE.Object3D,
  categoria: Categoria,
  medidas: MedidasPieza | undefined,
): void {
  if (categoria === 'motherboard') {
    const objetivo = dimensionesFormatoPlaca(medidas?.motherboardFormFactor)
    const datos = modelo.userData as { width_mm?: unknown; height_mm?: unknown }
    if (objetivo === null) {
      escalar(modelo, 1, 1, 1)
      return
    }
    escalar(
      modelo,
      factorEscala(objetivo[0], medida(datos.width_mm)),
      factorEscala(objetivo[1], medida(datos.height_mm)),
      1,
    )
    return
  }

  if (categoria === 'gpu') {
    const datos = modelo.userData as { length_mm?: unknown }
    escalar(
      modelo,
      factorEscala(medidas?.gpuLengthMm, medida(datos.length_mm)),
      1,
      1,
    )
    return
  }

  if (categoria === 'cooler') {
    const datos = modelo.userData as { radiator_mm?: unknown }
    const radiador = grupoRadiador(modelo)
    if (radiador === null) return
    escalarRadiador(
      radiador,
      factorEscala(medidas?.radiatorMm, medida(datos.radiator_mm)),
    )
  }
}
