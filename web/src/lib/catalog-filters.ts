/** Filtros, orden y ficha del catálogo leídos desde la URL (spec 3.2). */
import { parsearBusqueda, parsearCategoria, parsearPagina, type Categoria } from './categories'

/** Campo por el que se puede ordenar el catálogo. */
export type OrdenCatalogo = 'name' | 'price'

/** Dirección del orden. */
export type DireccionOrden = 'asc' | 'desc'

/** Parámetros del catálogo que viven en la URL. */
export interface FiltrosUrlCatalogo {
  categoria: Categoria
  q?: string
  marca?: string
  socket?: string
  ram?: string
  min?: number
  max?: number
  orden?: OrdenCatalogo
  dir?: DireccionOrden
  pagina?: number
  pieza?: number
  soloCompatible?: true
}

/** `true` si la categoría admite el filtro de socket. */
export function categoriaAceptaSocket(categoria: Categoria): boolean {
  return categoria === 'cpu' || categoria === 'motherboard'
}

/** `true` si la categoría admite el filtro de tipo de memoria. */
export function categoriaAceptaRam(categoria: Categoria): boolean {
  return categoria === 'motherboard' || categoria === 'memory'
}

function parsearPrecio(valor: unknown): number | undefined {
  if (typeof valor === 'string' && valor.trim() === '') {
    return undefined
  }
  const numero = typeof valor === 'number' ? valor : Number(valor)
  return Number.isFinite(numero) && numero >= 0 ? numero : undefined
}

function parsearIdentificador(valor: unknown): number | undefined {
  const numero =
    typeof valor === 'number'
      ? valor
      : typeof valor === 'string' && valor.trim() !== ''
        ? Number(valor)
        : Number.NaN
  return Number.isInteger(numero) && numero >= 1 ? numero : undefined
}

function parsearBooleano(valor: unknown): true | undefined {
  return valor === true || valor === '1' || valor === 'true' ? true : undefined
}

/**
 * Convierte los parámetros de la URL en filtros tipados.
 *
 * Los filtros que no aplican a la categoría activa se descartan: la API
 * rechaza un socket en una GPU, así que la web no los conserva ni los envía.
 */
export function parsearFiltrosCatalogo(search: Record<string, unknown>): FiltrosUrlCatalogo {
  const categoria = parsearCategoria(search['categoria'])
  const socket = parsearBusqueda(search['socket'])
  const ram = parsearBusqueda(search['ram'])
  const orden = search['orden']
  const direccion = search['dir']
  const pagina = parsearPagina(search['pagina'])

  return {
    categoria,
    q: parsearBusqueda(search['q']),
    marca: parsearBusqueda(search['marca']),
    socket: categoriaAceptaSocket(categoria) ? socket : undefined,
    ram: categoriaAceptaRam(categoria) ? ram : undefined,
    min: parsearPrecio(search['min']),
    max: parsearPrecio(search['max']),
    orden: orden === 'price' || orden === 'name' ? orden : undefined,
    dir: direccion === 'desc' || direccion === 'asc' ? direccion : undefined,
    pagina: pagina === 1 ? undefined : pagina,
    pieza: parsearIdentificador(search['pieza']),
    soloCompatible: parsearBooleano(search['soloCompatible']),
  }
}

/** Valor del selector único de orden. */
export function valorOrden(filtros: FiltrosUrlCatalogo): string {
  const orden = filtros.orden ?? 'name'
  const direccion = filtros.dir ?? 'asc'
  return `${orden}-${direccion}`
}

/** Traduce el valor del selector único a orden y dirección. */
export function ordenDesdeValor(
  valor: string,
): { orden: OrdenCatalogo; dir: DireccionOrden } | undefined {
  if (valor === 'name-asc' || valor === 'name-desc' || valor === 'price-asc' || valor === 'price-desc') {
    const [orden, dir] = valor.split('-')
    return { orden: orden as OrdenCatalogo, dir: dir as DireccionOrden }
  }
  return undefined
}
