/** Categorías del catálogo y lectura de la URL (specs 2.2 y 3.1). */
import type { components } from '../api/schema'
import type { IconoNombre } from '../components/icon'

/** Categoría de pieza tal como la publica la API. */
export type Categoria = components['schemas']['Category']

/** Presentación en español de una categoría del catálogo. */
export interface CategoriaInfo {
  id: Categoria
  nombre: string
  descripcion: string
  icono: IconoNombre
}

/** Categorías en el orden del armador. */
export const CATEGORIAS: readonly CategoriaInfo[] = [
  {
    id: 'cpu',
    nombre: 'Procesador',
    descripcion: 'El motor de la configuración.',
    icono: 'cpu',
  },
  {
    id: 'motherboard',
    nombre: 'Placa madre',
    descripcion: 'Conecta y da soporte a las piezas.',
    icono: 'board',
  },
  {
    id: 'memory',
    nombre: 'Memoria RAM',
    descripcion: 'Capacidad y velocidad para trabajar.',
    icono: 'memory',
  },
  {
    id: 'gpu',
    nombre: 'Tarjeta gráfica',
    descripcion: 'Rendimiento en juegos y gráficos.',
    icono: 'gpu',
  },
  {
    id: 'storage',
    nombre: 'Almacenamiento',
    descripcion: 'Sistema, programas y datos.',
    icono: 'storage',
  },
  {
    id: 'psu',
    nombre: 'Fuente',
    descripcion: 'Energía estable para todo el equipo.',
    icono: 'power',
  },
  {
    id: 'case',
    nombre: 'Gabinete',
    descripcion: 'Espacio, ventilación y formato.',
    icono: 'case',
  },
  {
    id: 'cooler',
    nombre: 'Refrigeración',
    descripcion: 'Temperaturas controladas para la CPU.',
    icono: 'fan',
  },
]

/** `true` si el valor es una categoría del catálogo. */
export function esCategoria(valor: unknown): valor is Categoria {
  return CATEGORIAS.some((categoria) => categoria.id === valor)
}

/** Categoría desde un parámetro de URL; por defecto `cpu`. */
export function parsearCategoria(valor: unknown): Categoria {
  return esCategoria(valor) ? valor : 'cpu'
}

/** Número de página desde un parámetro de URL; por defecto 1. */
export function parsearPagina(valor: unknown): number {
  const numero = typeof valor === 'string' ? Number(valor) : valor
  return typeof numero === 'number' && Number.isInteger(numero) && numero >= 1 ? numero : 1
}

/** Texto de búsqueda normalizado desde la URL. */
export function parsearBusqueda(valor: unknown): string | undefined {
  if (typeof valor !== 'string') {
    return undefined
  }
  const texto = valor.trim()
  return texto === '' ? undefined : texto
}

/** Nombre en español de una categoría. */
export function nombreCategoria(categoria: Categoria): string {
  return CATEGORIAS.find((item) => item.id === categoria)?.nombre ?? categoria
}
