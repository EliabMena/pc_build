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

/**
 * Espera antes de escribir en la URL lo que se teclea (spec 3.2).
 *
 * Suficiente para no pedir una página por pulsación y corta para que el
 * resultado se sienta inmediato.
 */
export const ESPERA_FILTROS_MS = 300

/** Valores de texto tal como están en los campos del riel de filtros. */
export interface TextoFiltrosCatalogo {
  q: string
  marca: string
  socket: string
  ram: string
  min: string
  max: string
}

/** Copia los filtros de la URL a los campos de texto del riel. */
export function textoDesdeFiltros(filtros: FiltrosUrlCatalogo): TextoFiltrosCatalogo {
  return {
    q: filtros.q ?? '',
    marca: filtros.marca ?? '',
    socket: filtros.socket ?? '',
    ram: filtros.ram ?? '',
    min: filtros.min === undefined ? '' : String(filtros.min),
    max: filtros.max === undefined ? '' : String(filtros.max),
  }
}

function precioDesdeTexto(valor: string): number | undefined {
  const limpio = valor.trim()
  if (limpio === '') {
    return undefined
  }
  const numero = Number(limpio)
  return Number.isFinite(numero) && numero >= 0 ? numero : undefined
}

/** Mensaje de error de precios, o `undefined` si se pueden aplicar. */
export function validarTextoFiltros(texto: TextoFiltrosCatalogo): string | undefined {
  for (const valor of [texto.min, texto.max]) {
    if (valor.trim() === '') {
      continue
    }
    const numero = Number(valor)
    if (!Number.isFinite(numero) || numero < 0) {
      return 'Escribe precios válidos, sin letras ni signos.'
    }
  }
  const minimo = precioDesdeTexto(texto.min)
  const maximo = precioDesdeTexto(texto.max)
  if (minimo !== undefined && maximo !== undefined && minimo > maximo) {
    return 'El precio mínimo no puede ser mayor que el máximo.'
  }
  return undefined
}

/**
 * Combina lo tecleado con los filtros vigentes.
 *
 * Reinicia la página y cierra la ficha para que el resultado no quede en una
 * página que ya no existe; descarta socket y memoria fuera de su categoría,
 * como ya hace la lectura de la URL.
 */
export function filtrosDesdeTexto(
  actual: FiltrosUrlCatalogo,
  texto: TextoFiltrosCatalogo,
): FiltrosUrlCatalogo {
  const recortar = (valor: string): string | undefined => {
    const limpio = valor.trim()
    return limpio === '' ? undefined : limpio
  }

  return {
    categoria: actual.categoria,
    q: recortar(texto.q),
    marca: recortar(texto.marca),
    socket: categoriaAceptaSocket(actual.categoria) ? recortar(texto.socket) : undefined,
    ram: categoriaAceptaRam(actual.categoria) ? recortar(texto.ram) : undefined,
    min: precioDesdeTexto(texto.min),
    max: precioDesdeTexto(texto.max),
    orden: actual.orden,
    dir: actual.dir,
    pagina: undefined,
    pieza: undefined,
    soloCompatible: actual.soloCompatible,
  }
}

/** Quita los filtros y conserva categoría y orden, como antes del rediseño. */
export function limpiarFiltrosCatalogo(actual: FiltrosUrlCatalogo): FiltrosUrlCatalogo {
  return {
    categoria: actual.categoria,
    orden: actual.orden,
    dir: actual.dir,
  }
}

/**
 * Firma estable de los filtros.
 *
 * Comparar firmas evita navegar (y pedir) cuando un cambio deja la URL igual,
 * y distingue un cambio propio de uno externo (atrás/adelante o recarga).
 */
export function firmaFiltros(filtros: FiltrosUrlCatalogo): string {
  return JSON.stringify([
    filtros.categoria,
    filtros.q ?? '',
    filtros.marca ?? '',
    filtros.socket ?? '',
    filtros.ram ?? '',
    filtros.min ?? '',
    filtros.max ?? '',
    filtros.orden ?? '',
    filtros.dir ?? '',
    filtros.pagina ?? '',
    filtros.pieza ?? '',
    filtros.soloCompatible === true,
  ])
}

/** Temporizador mínimo, inyectable para probar la espera sin relojes reales. */
export interface TemporizadorFiltros {
  programar: (accion: () => void) => void
  cancelar: () => void
  volcar: () => void
}

interface RelojFiltros {
  programar: (accion: () => void, retraso: number) => unknown
  cancelar: (identificador: unknown) => void
}

const relojNativo: RelojFiltros = {
  programar: (accion, retraso) => setTimeout(accion, retraso),
  cancelar: (identificador) =>
    clearTimeout(identificador as ReturnType<typeof setTimeout>),
}

/**
 * Una sola aplicación pendiente: cada pulsación reemplaza a la anterior.
 *
 * `volcar` aplica ya lo último tecleado (al salir del campo o enviar el
 * formulario) sin esperar la demora.
 */
export function crearTemporizadorFiltros(
  retraso = ESPERA_FILTROS_MS,
  reloj: RelojFiltros = relojNativo,
): TemporizadorFiltros {
  let identificador: unknown = null
  let pendiente: (() => void) | null = null

  const cancelar = () => {
    if (identificador !== null) {
      reloj.cancelar(identificador)
    }
    identificador = null
    pendiente = null
  }

  return {
    programar(accion) {
      cancelar()
      pendiente = accion
      identificador = reloj.programar(() => {
        const ejecutar = pendiente
        identificador = null
        pendiente = null
        ejecutar?.()
      }, retraso)
    },
    cancelar,
    volcar() {
      const ejecutar = pendiente
      cancelar()
      ejecutar?.()
    },
  }
}
