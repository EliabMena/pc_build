/**
 * Piezas que la persona va agregando desde el catálogo (spec 3.2).
 *
 * El armador (3.3) leerá esta misma lista. Se guarda en el navegador para que
 * sobreviva a la recarga; ningún dato personal sale del equipo.
 */
import type { components } from '../api/schema'
import { esCategoria, type Categoria } from './categories'

type ComponentSummary = components['schemas']['ComponentSummary']

/** Pieza elegida dentro de la configuración en curso. */
export interface PiezaElegida {
  id: number
  category: Categoria
  brand: string
  name: string
  reference_price: number | null
  quantity: number
  /** `model_key` que publica la API; el visor lo usa para elegir el modelo 3D. */
  model_key?: string | null
}

/** Parte del almacenamiento del navegador que usa este módulo. */
export interface Almacen {
  getItem(clave: string): string | null
  setItem(clave: string, valor: string): void
}

export const CLAVE_MI_CONFIGURACION = 'pc-builder:mi-configuracion'

/** Explica si una pieza reemplaza una categoría o se suma a almacenamiento. */
export function textoAgregarPieza(categoria: Categoria): string {
  return categoria === 'storage'
    ? 'Al agregarla, se suma a las unidades de almacenamiento de tu configuración en curso.'
    : 'Al agregarla, reemplaza la pieza de la misma categoría en tu configuración en curso.'
}

function esPiezaElegida(valor: unknown): valor is PiezaElegida {
  if (typeof valor !== 'object' || valor === null) {
    return false
  }
  const pieza = valor as Record<string, unknown>
  return (
    typeof pieza['id'] === 'number' &&
    Number.isInteger(pieza['id']) &&
    pieza['id'] >= 1 &&
    esCategoria(pieza['category']) &&
    typeof pieza['brand'] === 'string' &&
    typeof pieza['name'] === 'string' &&
    typeof pieza['quantity'] === 'number' &&
    Number.isInteger(pieza['quantity']) &&
    pieza['quantity'] >= 1 &&
    pieza['quantity'] <= 32767 &&
    ((pieza['category'] === 'memory' || pieza['category'] === 'storage') ||
      pieza['quantity'] === 1) &&
    (pieza['reference_price'] === null ||
      typeof pieza['reference_price'] === 'undefined' ||
      (typeof pieza['reference_price'] === 'number' &&
        Number.isFinite(pieza['reference_price']))) &&
    (pieza['model_key'] === null ||
      typeof pieza['model_key'] === 'undefined' ||
      typeof pieza['model_key'] === 'string')
  )
}

/** Lista guardada; los datos dañados se descartan en silencio. */
export function leerPiezas(almacen: Almacen): PiezaElegida[] {
  try {
    const crudo = almacen.getItem(CLAVE_MI_CONFIGURACION)
    if (crudo === null) {
      return []
    }
    const datos: unknown = JSON.parse(crudo)
    if (!Array.isArray(datos)) {
      return []
    }
    return datos.filter(esPiezaElegida).map((pieza) => ({
      ...pieza,
      reference_price: typeof pieza.reference_price === 'number' ? pieza.reference_price : null,
      model_key: typeof pieza.model_key === 'string' ? pieza.model_key : null,
    }))
  } catch {
    return []
  }
}

/**
 * Agrega una pieza y devuelve la lista actualizada.
 *
 * Una pieza por categoría: elegir otra del mismo tipo reemplaza la anterior.
 */
export function agregarPieza(almacen: Almacen, pieza: ComponentSummary): PiezaElegida[] {
  const elegida: PiezaElegida = {
    id: pieza.id,
    category: pieza.category,
    brand: pieza.brand,
    name: pieza.name,
    reference_price: pieza.reference_price ?? null,
    quantity: 1,
    model_key: typeof pieza.model_key === 'string' ? pieza.model_key : null,
  }
  const actuales = leerPiezas(almacen)
  const repetida = pieza.category === 'storage'
    ? actuales.find((existente) => existente.id === pieza.id)
    : undefined
  const piezas = actuales.filter(
    (existente) =>
      existente.category !== pieza.category || pieza.category === 'storage',
  )
  if (repetida !== undefined) {
    const indice = piezas.findIndex((existente) => existente.id === pieza.id)
    piezas[indice] = { ...elegida, quantity: Math.min(repetida.quantity + 1, 32767) }
  } else {
    piezas.push(elegida)
  }

  try {
    almacen.setItem(CLAVE_MI_CONFIGURACION, JSON.stringify(piezas))
  } catch {
    // Sin espacio o almacenamiento bloqueado: la pieza igual queda en memoria.
  }

  return piezas
}

/** Cambia unidades de memoria o almacenamiento y devuelve la lista actualizada. */
export function actualizarCantidad(
  almacen: Almacen,
  id: number,
  cantidad: number,
): PiezaElegida[] {
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 32767) {
    return leerPiezas(almacen)
  }
  const piezas = leerPiezas(almacen).map((pieza) =>
    pieza.id === id && (pieza.category === 'memory' || pieza.category === 'storage')
      ? { ...pieza, quantity: cantidad }
      : pieza,
  )
  guardarPiezas(almacen, piezas)
  return piezas
}

/** Quita una pieza elegida por su identificador. */
export function quitarPieza(almacen: Almacen, id: number): PiezaElegida[] {
  const piezas = leerPiezas(almacen).filter((pieza) => pieza.id !== id)
  guardarPiezas(almacen, piezas)
  return piezas
}

function guardarPiezas(almacen: Almacen, piezas: PiezaElegida[]): void {
  try {
    almacen.setItem(CLAVE_MI_CONFIGURACION, JSON.stringify(piezas))
  } catch {
    // Sin espacio o almacenamiento bloqueado: los cambios siguen en memoria.
  }
}
