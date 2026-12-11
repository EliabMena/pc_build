import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  useCatalogo,
  useCompatibilidadCandidatos,
  useComponente,
} from '../api/queries'
import { Consulta, EstadoVacio } from '../components/data-state'
import { EspecificacionesClave } from '../components/especificaciones-clave'
import { FiltrosActivos } from '../components/filtros-activos'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFichaDetalle,
  claseInsignia,
  claseTarjeta,
} from '../components/ui'
import { CATEGORIAS, nombreCategoria, type Categoria } from '../lib/categories'
import {
  categoriaAceptaRam,
  categoriaAceptaSocket,
  crearTemporizadorFiltros,
  filtrosDesdeTexto,
  firmaFiltros,
  limpiarFiltrosCatalogo,
  ordenDesdeValor,
  parsearFiltrosCatalogo,
  textoDesdeFiltros,
  validarTextoFiltros,
  valorOrden,
  type FiltrosUrlCatalogo,
  type TextoFiltrosCatalogo,
} from '../lib/catalog-filters'
import { formatearEntero, formatearPrecio } from '../lib/format'
import { agregarPieza, leerPiezas, textoAgregarPieza, type PiezaElegida } from '../lib/mi-configuracion'
import {
  esCompatibleCandidato,
  etiquetaVeredicto,
  veredictoCandidato,
  type VeredictoCandidato,
} from '../lib/compatibilidad'
import { etiquetaCampo, filasEspecificacion } from '../lib/specs'
import { VisorPieza } from '../visor/visor-pieza'

const TAMANO_PAGINA = 12

const CLASE_CAMPO =
  'min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-sm text-on-surface placeholder:text-on-surface-variant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

const CLASE_ETIQUETA =
  'mb-gutter-xs block text-label-xs tracking-wide text-on-surface-variant uppercase'

type ClaveFiltro = 'q' | 'marca' | 'socket' | 'ram' | 'min' | 'max'

interface ChipFiltro {
  clave: ClaveFiltro
  etiqueta: string
}

export const Route = createFileRoute('/catalogo')({
  validateSearch: (search: Record<string, unknown>): FiltrosUrlCatalogo =>
    parsearFiltrosCatalogo(search),
  component: Catalogo,
})

function Catalogo() {
  const busqueda = Route.useSearch()
  const navegar = Route.useNavigate()
  const [texto, setTexto] = useState<TextoFiltrosCatalogo>(() => textoDesdeFiltros(busqueda))
  const [errorFiltros, setErrorFiltros] = useState<string | undefined>(undefined)

  const busquedaRef = useRef(busqueda)
  busquedaRef.current = busqueda
  const textoRef = useRef(texto)
  textoRef.current = texto
  const filtrosRef = useRef(busqueda)
  const firmaActualRef = useRef(firmaFiltros(busqueda))
  const origenPropioRef = useRef<string | null>(null)
  const [espera] = useState(() => crearTemporizadorFiltros())

  const firmaUrl = firmaFiltros(busqueda)

  useEffect(() => {
    if (origenPropioRef.current === firmaUrl) {
      origenPropioRef.current = null
      return
    }

    const actual = busquedaRef.current
    firmaActualRef.current = firmaUrl
    filtrosRef.current = actual
    espera.cancelar()
    const desdeUrl = textoDesdeFiltros(actual)
    textoRef.current = desdeUrl
    setTexto(desdeUrl)
    setErrorFiltros(undefined)
  }, [firmaUrl, espera])

  useEffect(() => () => espera.cancelar(), [espera])

  const categoria = busqueda.categoria
  const nombreCategoriaActual = nombreCategoria(categoria)
  const pagina = busqueda.pagina ?? 1

  const consulta = useCatalogo({
    category: categoria,
    q: busqueda.q,
    brand: busqueda.marca,
    socket: busqueda.socket,
    memory_type: busqueda.ram,
    min_price: busqueda.min,
    max_price: busqueda.max,
    sort: busqueda.orden,
    order: busqueda.dir,
    page: pagina,
    page_size: TAMANO_PAGINA,
  })

  const [configuracionEnCurso, setConfiguracionEnCurso] = useState<PiezaElegida[]>([])
  useEffect(() => {
    setConfiguracionEnCurso(leerPiezas(window.localStorage))
  }, [busqueda.soloCompatible])

  const candidatos = consulta.data?.items ?? []
  const filtroCompatibles = busqueda.soloCompatible === true && configuracionEnCurso.length > 0
  const compatibilidades = useCompatibilidadCandidatos(
    configuracionEnCurso,
    candidatos,
    filtroCompatibles,
  )
  const validandoCompatibles =
    filtroCompatibles && compatibilidades.some((candidato) => candidato.isPending)
  const errorCompatibles =
    filtroCompatibles && compatibilidades.some((candidato) => candidato.isError)
  const filtrarCompatibles =
    filtroCompatibles && !validandoCompatibles && !errorCompatibles
  const veredictos = new Map<number, VeredictoCandidato>()
  candidatos.forEach((pieza, indice) => {
    const informe = compatibilidades[indice]?.data
    if (informe !== undefined) {
      veredictos.set(pieza.id, veredictoCandidato(informe, pieza.id))
    }
  })
  const piezasVisibles = filtrarCompatibles
    ? candidatos.filter((pieza, indice) => {
        const informe = compatibilidades[indice]?.data
        return informe !== undefined && esCompatibleCandidato(informe, pieza.id)
      })
    : candidatos

  const chips: ChipFiltro[] = []
  if (busqueda.q !== undefined) {
    chips.push({ clave: 'q', etiqueta: `Búsqueda: ${busqueda.q}` })
  }
  if (busqueda.marca !== undefined) {
    chips.push({ clave: 'marca', etiqueta: `Marca: ${busqueda.marca}` })
  }
  if (busqueda.socket !== undefined) {
    chips.push({ clave: 'socket', etiqueta: `Socket: ${busqueda.socket}` })
  }
  if (busqueda.ram !== undefined) {
    chips.push({ clave: 'ram', etiqueta: `Memoria: ${busqueda.ram}` })
  }
  if (busqueda.min !== undefined) {
    chips.push({ clave: 'min', etiqueta: `Desde ${formatearPrecio(busqueda.min)}` })
  }
  if (busqueda.max !== undefined) {
    chips.push({ clave: 'max', etiqueta: `Hasta ${formatearPrecio(busqueda.max)}` })
  }

  function navegarCon(siguiente: FiltrosUrlCatalogo) {
    const firma = firmaFiltros(siguiente)
    if (firma === firmaActualRef.current) {
      return
    }
    firmaActualRef.current = firma
    filtrosRef.current = siguiente
    origenPropioRef.current = firma
    void navegar({ search: () => siguiente })
  }

  function aplicarTexto() {
    const error = validarTextoFiltros(textoRef.current)
    setErrorFiltros(error)
    if (error !== undefined) {
      return
    }
    navegarCon(filtrosDesdeTexto(filtrosRef.current, textoRef.current))
  }

  function programarTexto() {
    const error = validarTextoFiltros(textoRef.current)
    setErrorFiltros(error)
    if (error !== undefined) {
      espera.cancelar()
      return
    }
    espera.programar(aplicarTexto)
  }

  function cambiarTexto(campo: keyof TextoFiltrosCatalogo, valor: string) {
    const siguiente = { ...textoRef.current, [campo]: valor }
    textoRef.current = siguiente
    setTexto(siguiente)
    programarTexto()
  }

  function alEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    espera.volcar()
  }

  function alTeclear(evento: KeyboardEvent<HTMLFormElement>) {
    if (evento.key !== 'Enter' || evento.nativeEvent.isComposing) {
      return
    }
    const objetivo = evento.target
    if (objetivo instanceof HTMLInputElement) {
      evento.preventDefault()
      espera.volcar()
    }
  }

  function cambiarCategoria(id: Categoria) {
    espera.cancelar()
    const base = filtrosDesdeTexto(filtrosRef.current, textoRef.current)
    const siguiente: FiltrosUrlCatalogo = {
      ...base,
      categoria: id,
      socket: undefined,
      ram: undefined,
    }
    const siguienteTexto = { ...textoRef.current, socket: '', ram: '' }
    textoRef.current = siguienteTexto
    setTexto(siguienteTexto)
    navegarCon(siguiente)
  }

  function cambiarOrden(valor: string) {
    const orden = ordenDesdeValor(valor)
    if (orden === undefined) {
      return
    }
    espera.cancelar()
    const base = filtrosDesdeTexto(filtrosRef.current, textoRef.current)
    navegarCon({ ...base, orden: orden.orden, dir: orden.dir })
  }

  function quitarFiltro(clave: ClaveFiltro) {
    espera.cancelar()
    const base = filtrosDesdeTexto(filtrosRef.current, textoRef.current)
    const siguiente: FiltrosUrlCatalogo = { ...base, pagina: undefined, pieza: undefined }
    delete siguiente[clave]
    const siguienteTexto = textoDesdeFiltros(siguiente)
    textoRef.current = siguienteTexto
    setTexto(siguienteTexto)
    setErrorFiltros(undefined)
    navegarCon(siguiente)
  }

  function limpiarFiltros() {
    espera.cancelar()
    const siguiente = limpiarFiltrosCatalogo(filtrosRef.current)
    const siguienteTexto = textoDesdeFiltros(siguiente)
    textoRef.current = siguienteTexto
    setTexto(siguienteTexto)
    setErrorFiltros(undefined)
    navegarCon(siguiente)
  }

  function cambiarSoloCompatibles(activo: boolean) {
    espera.cancelar()
    const base = filtrosDesdeTexto(filtrosRef.current, textoRef.current)
    navegarCon({ ...base, soloCompatible: activo ? true : undefined })
  }

  function irAPagina(destino: number) {
    espera.cancelar()
    const base = filtrosDesdeTexto(filtrosRef.current, textoRef.current)
    navegarCon({
      ...base,
      pagina: destino === 1 ? undefined : destino,
      pieza: undefined,
    })
  }

  function abrirFicha(id: number) {
    espera.cancelar()
    const error = validarTextoFiltros(textoRef.current)
    const base =
      error === undefined
        ? filtrosDesdeTexto(filtrosRef.current, textoRef.current)
        : filtrosRef.current
    navegarCon({ ...base, pagina: filtrosRef.current.pagina, pieza: id })
  }

  const activos =
    chips.length === 0
      ? 'Sin filtros'
      : `${chips.length} activo${chips.length === 1 ? '' : 's'}`

  return (
    <div>
      <PageHeader
        eyebrow="Catálogo"
        titulo="Piezas para tu configuración"
        descripcion="Explora por categoría, busca, filtra y ordena. Los datos y precios vienen del dataset; los precios no son en vivo."
      />

      <div className="flex flex-col gap-gutter-md">
        <nav aria-label="Categorías" className="overflow-x-auto">
          <ul className="flex items-center gap-gutter-xs">
            {CATEGORIAS.map((item) => {
              const activa = item.id === categoria
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={activa ? 'page' : undefined}
                    onClick={() => cambiarCategoria(item.id)}
                    className={`inline-flex min-h-11 items-center gap-gutter-xs rounded px-gutter-sm text-label-lg transition-colors duration-150 ${
                      activa
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                    }`}
                  >
                    <Icono nombre={item.icono} className="size-4" />
                    {item.nombre}
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="grid gap-gutter-lg lg:grid-cols-4 lg:items-start">
          <aside
            aria-labelledby="filtros-titulo"
            className="riel-filtros lg:sticky lg:top-16 lg:z-30 lg:col-span-1"
          >
            <div className="border-t-2 border-outline bg-surface-container-lowest p-gutter-md">
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <h2
                  id="filtros-titulo"
                  className="text-label-lg tracking-widest text-on-surface uppercase"
                >
                  Filtros
                </h2>
                <span className="font-mono text-label-sm text-on-surface-variant tabular-nums">
                  {activos}
                </span>
              </div>

              <form
                className="mt-gutter-md flex flex-col gap-gutter-sm"
                onSubmit={alEnviar}
                onKeyDown={alTeclear}
              >
                <fieldset className="flex min-w-0 flex-col gap-gutter-sm">
                  <legend className="sr-only">Filtros del catálogo</legend>

                  <div>
                    <label htmlFor="buscar-pieza" className={CLASE_ETIQUETA}>
                      Buscar en {nombreCategoriaActual.toLowerCase()}
                    </label>
                    <div className="relative">
                      <Icono
                        nombre="search"
                        className="pointer-events-none absolute top-1/2 left-gutter-sm size-4 -translate-y-1/2 text-on-surface-variant"
                      />
                      <input
                        id="buscar-pieza"
                        name="q"
                        type="search"
                        value={texto.q}
                        onChange={(evento) => cambiarTexto('q', evento.target.value)}
                        placeholder="Nombre o marca"
                        className={`${CLASE_CAMPO} pr-gutter-sm pl-gutter-xl`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-gutter-sm sm:grid-cols-3 lg:grid-cols-1">
                    <div>
                      <label htmlFor="filtro-marca" className={CLASE_ETIQUETA}>
                        Marca
                      </label>
                      <input
                        id="filtro-marca"
                        name="marca"
                        type="search"
                        value={texto.marca}
                        onChange={(evento) => cambiarTexto('marca', evento.target.value)}
                        placeholder="Marca exacta"
                        aria-describedby="filtros-ayuda"
                        className={CLASE_CAMPO}
                      />
                    </div>

                    {categoriaAceptaSocket(categoria) ? (
                      <div>
                        <label htmlFor="filtro-socket" className={CLASE_ETIQUETA}>
                          Socket
                        </label>
                        <input
                          id="filtro-socket"
                          name="socket"
                          type="search"
                          value={texto.socket}
                          onChange={(evento) => cambiarTexto('socket', evento.target.value)}
                          placeholder="Socket exacto"
                          aria-describedby="filtros-ayuda"
                          className={CLASE_CAMPO}
                        />
                      </div>
                    ) : null}

                    {categoriaAceptaRam(categoria) ? (
                      <div>
                        <label htmlFor="filtro-ram" className={CLASE_ETIQUETA}>
                          Tipo de memoria
                        </label>
                        <input
                          id="filtro-ram"
                          name="ram"
                          type="search"
                          value={texto.ram}
                          onChange={(evento) => cambiarTexto('ram', evento.target.value)}
                          placeholder="Tipo exacto"
                          aria-describedby="filtros-ayuda"
                          className={CLASE_CAMPO}
                        />
                      </div>
                    ) : null}

                    <div className="col-span-2 grid grid-cols-2 gap-gutter-sm sm:col-span-3 lg:col-span-1">
                      <div>
                        <label htmlFor="filtro-min" className={CLASE_ETIQUETA}>
                          Precio mínimo (USD)
                        </label>
                        <input
                          id="filtro-min"
                          name="min"
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={texto.min}
                          onChange={(evento) => cambiarTexto('min', evento.target.value)}
                          className={`${CLASE_CAMPO} tabular-nums`}
                        />
                      </div>

                      <div>
                        <label htmlFor="filtro-max" className={CLASE_ETIQUETA}>
                          Precio máximo (USD)
                        </label>
                        <input
                          id="filtro-max"
                          name="max"
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={texto.max}
                          onChange={(evento) => cambiarTexto('max', evento.target.value)}
                          className={`${CLASE_CAMPO} tabular-nums`}
                        />
                      </div>
                    </div>
                  </div>

                  {errorFiltros !== undefined ? (
                    <p role="alert" className="text-body-sm text-error">
                      {errorFiltros}
                    </p>
                  ) : null}

                  <div>
                    <label htmlFor="filtro-orden" className={CLASE_ETIQUETA}>
                      Ordenar por
                    </label>
                    <select
                      id="filtro-orden"
                      name="orden"
                      value={valorOrden(busqueda)}
                      onChange={(evento) => cambiarOrden(evento.target.value)}
                      className={CLASE_CAMPO}
                    >
                      <option value="name-asc">Nombre: A–Z</option>
                      <option value="name-desc">Nombre: Z–A</option>
                      <option value="price-asc">Precio: menor a mayor</option>
                      <option value="price-desc">Precio: mayor a menor</option>
                    </select>
                  </div>
                </fieldset>

                <p id="filtros-ayuda" className="text-label-xs text-on-surface-variant">
                  Marca, socket y memoria: coincidencia exacta con el dataset. Precios en USD.
                </p>

                {chips.length > 0 ? (
                  <div className="flex flex-col gap-gutter-sm border-t border-outline-variant pt-gutter-sm">
                    <FiltrosActivos chips={chips} alQuitar={quitarFiltro} />
                    <button
                      type="button"
                      className={`${claseBotonSecundario} w-full`}
                      onClick={limpiarFiltros}
                    >
                      Limpiar filtros
                    </button>
                  </div>
                ) : null}
              </form>
            </div>
          </aside>

          <div className="flex min-w-0 flex-col gap-gutter-md lg:col-span-3">
            {configuracionEnCurso.length > 0 ? (
              <div className="flex flex-col gap-gutter-sm rounded border border-outline-variant bg-surface-container-lowest p-gutter-md">
                <label className="flex items-start gap-gutter-sm">
                  <input
                    type="checkbox"
                    checked={busqueda.soloCompatible === true}
                    onChange={(evento) => cambiarSoloCompatibles(evento.target.checked)}
                    className="mt-0.5 size-5 shrink-0 accent-primary"
                  />
                  <span>
                    <span className="block text-label-lg text-on-surface">
                      Solo compatibles con mi configuración
                    </span>
                    <span className="mt-gutter-xs block text-body-sm text-on-surface-variant">
                      La API evalúa cada pieza de esta página junto con lo que ya elegiste. Una
                      pieza sin datos suficientes no se muestra como compatible.
                    </span>
                  </span>
                </label>
                {validandoCompatibles ? (
                  <p role="status" className="text-body-sm text-on-surface-variant">
                    Validando compatibilidad de esta página…
                  </p>
                ) : null}
                {errorCompatibles ? (
                  <p role="alert" className="text-body-sm text-warning">
                    No se pudo validar la compatibilidad de esta página. Se muestran todas las
                    piezas.
                  </p>
                ) : null}
              </div>
            ) : null}

            {busqueda.pieza !== undefined ? (
              <FichaPieza
                key={busqueda.pieza}
                id={busqueda.pieza}
                alCerrar={() =>
                  void navegar({ search: (anterior) => ({ ...anterior, pieza: undefined }) })
                }
                alAgregar={() => setConfiguracionEnCurso(leerPiezas(window.localStorage))}
              />
            ) : null}

            <section aria-labelledby="resultados" aria-busy={consulta.isFetching}>
              <div className="mb-gutter-sm flex flex-wrap items-baseline justify-between gap-gutter-sm">
                <h2 id="resultados" className="text-headline-md text-on-surface">
                  Resultados
                </h2>
                {consulta.isFetching && !consulta.isPending ? (
                  <p role="status" className="text-body-sm text-on-surface-variant">
                    Actualizando resultados…
                  </p>
                ) : null}
              </div>
              {filtrarCompatibles ? (
                <p role="status" className="mb-gutter-sm text-body-sm text-on-surface-variant">
                  Mostrando {formatearEntero(piezasVisibles.length)} de{' '}
                  {formatearEntero(candidatos.length)} piezas de esta página compatibles con tu
                  configuración.
                </p>
              ) : null}

              <div
                className={
                  consulta.isFetching && !consulta.isPending
                    ? 'opacity-60 transition-opacity duration-150'
                    : 'transition-opacity duration-150'
                }
              >
                <Consulta consulta={consulta} mensajeCarga="Cargando catálogo…">
                  {(resultado) => {
                    const totalPaginas = Math.max(
                      1,
                      Math.ceil(resultado.total / Math.max(1, resultado.page_size)),
                    )

                    if (
                      resultado.items.length === 0 ||
                      (filtrarCompatibles && piezasVisibles.length === 0)
                    ) {
                      const sinCompatibles = resultado.items.length > 0 && filtrarCompatibles
                      return (
                        <EstadoVacio
                          titulo={
                            sinCompatibles
                              ? 'No hay piezas compatibles en esta página'
                              : 'No encontramos piezas'
                          }
                          detalle={
                            sinCompatibles
                              ? 'Ninguna pieza de esta página es compatible con tu configuración actual. Puedes ver todas o cambiar las piezas elegidas.'
                              : chips.length > 0
                                ? 'Ninguna pieza de esta categoría cumple los filtros activos.'
                                : 'Esta categoría todavía no tiene piezas cargadas.'
                          }
                          accion={
                            sinCompatibles ? (
                              <button
                                type="button"
                                className={claseBotonSecundario}
                                onClick={() => cambiarSoloCompatibles(false)}
                              >
                                Ver todas las piezas
                              </button>
                            ) : chips.length > 0 ? (
                              <button
                                type="button"
                                className={claseBotonSecundario}
                                onClick={limpiarFiltros}
                              >
                                Quitar filtros
                              </button>
                            ) : undefined
                          }
                        />
                      )
                    }

                    return (
                      <div className="flex flex-col gap-gutter-md">
                        <ul className="grid gap-gutter-md sm:grid-cols-2 xl:grid-cols-3">
                          {piezasVisibles.map((pieza) => (
                            <li
                              key={pieza.id}
                              className={`${claseTarjeta} flex flex-col gap-gutter-xs`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
                                <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                                  {pieza.brand}
                                </p>
                                <div className="flex flex-wrap items-center gap-gutter-xs">
                                  {filtrarCompatibles ? (
                                    <span
                                      className={`${claseInsignia} bg-success-container text-on-success-container`}
                                    >
                                      {etiquetaVeredicto(veredictos.get(pieza.id) ?? 'compatible')}
                                    </span>
                                  ) : null}
                                  <span
                                    className={`${claseInsignia} bg-surface-container text-on-surface-variant`}
                                  >
                                    {nombreCategoriaActual}
                                  </span>
                                </div>
                              </div>
                              <h3 className="text-title-md text-on-surface">{pieza.name}</h3>
                              <p className="text-body-md text-on-surface tabular-nums">
                                {formatearPrecio(pieza.reference_price)}
                              </p>
                              <EspecificacionesClave specs={pieza.key_specs} />
                              <div className="mt-auto pt-gutter-sm">
                                <button
                                  type="button"
                                  className={claseBotonSecundario}
                                  onClick={() => abrirFicha(pieza.id)}
                                >
                                  Ver ficha
                                  <Icono nombre="arrowRight" className="size-4" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>

                        <div className="flex flex-wrap items-center justify-between gap-gutter-sm rounded border border-outline-variant p-gutter-sm">
                          <p className="text-body-sm text-on-surface-variant" aria-live="polite">
                            Página {formatearEntero(resultado.page)} de{' '}
                            {formatearEntero(totalPaginas)} · {formatearEntero(resultado.total)}{' '}
                            {resultado.total === 1 ? 'pieza' : 'piezas'}
                          </p>
                          <div className="flex gap-gutter-sm">
                            <button
                              type="button"
                              disabled={resultado.page <= 1 || consulta.isFetching}
                              className={claseBotonSecundario}
                              onClick={() => irAPagina(Math.max(1, resultado.page - 1))}
                            >
                              <Icono nombre="chevronLeft" className="size-4" />
                              Anterior
                            </button>
                            <button
                              type="button"
                              disabled={resultado.page >= totalPaginas || consulta.isFetching}
                              className={claseBotonSecundario}
                              onClick={() => irAPagina(resultado.page + 1)}
                            >
                              Siguiente
                              <Icono nombre="chevronRight" className="size-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  }}
                </Consulta>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}

interface FichaPiezaProps {
  id: number
  alCerrar: () => void
  alAgregar: () => void
}

function FichaPieza({ id, alCerrar, alAgregar }: FichaPiezaProps) {
  const detalle = useComponente(id)
  const [agregado, setAgregado] = useState(false)
  const referencia = useRef<HTMLElement>(null)

  useEffect(() => {
    const elemento = referencia.current
    if (elemento === null) {
      return
    }
    elemento.focus({ preventScroll: true })
    const reducirMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    elemento.scrollIntoView({
      behavior: reducirMovimiento ? 'auto' : 'smooth',
      block: 'start',
    })
  }, [])

  return (
    <section
      ref={referencia}
      tabIndex={-1}
      aria-labelledby="ficha-titulo"
      className="rounded-xl border border-outline-variant bg-surface-container-low p-gutter-md md:p-gutter-lg"
    >
      <div className="mb-gutter-md flex items-start justify-between gap-gutter-md">
        <div>
          <p className="text-label-sm tracking-widest text-on-surface-variant uppercase">
            Ficha de pieza
          </p>
          <h2 id="ficha-titulo" className="mt-gutter-xs text-headline-md text-on-surface">
            Detalle
          </h2>
        </div>
        <button type="button" className={claseBotonSecundario} onClick={alCerrar}>
          <Icono nombre="chevronLeft" className="size-4" />
          Volver al listado
        </button>
      </div>

      <Consulta consulta={detalle} mensajeCarga="Cargando ficha…">
        {(pieza) => (
          <div className={claseFichaDetalle}>
            <div className="flex flex-col gap-gutter-md lg:col-span-2">
              <div>
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <span
                    className={`${claseInsignia} bg-surface-container text-on-surface-variant`}
                  >
                    {nombreCategoria(pieza.category)}
                  </span>
                  <span className="text-label-sm tracking-widest text-on-surface-variant uppercase">
                    {pieza.brand}
                  </span>
                </div>
                <h3 className="mt-gutter-sm text-headline-md text-on-surface">{pieza.name}</h3>
                <p className="mt-gutter-xs text-title-md text-on-surface tabular-nums">
                  {formatearPrecio(pieza.reference_price)}
                </p>
              </div>

              <VisorPieza
                categoria={pieza.category}
                modelKey={pieza.model_key}
                specs={pieza.specs}
                nombre={pieza.name}
              />

              <dl className="grid gap-x-gutter-lg gap-y-gutter-sm sm:grid-cols-2">
                {filasEspecificacion(pieza.specs, pieza.power_connectors).map((fila) => (
                  <div
                    key={fila.etiqueta}
                    className="border-b border-outline-variant pb-gutter-sm"
                  >
                    <dt className="text-label-sm tracking-wide text-on-surface-variant uppercase">
                      {fila.etiqueta}
                    </dt>
                    <dd className="mt-gutter-xs text-body-md text-on-surface">{fila.valor}</dd>
                  </div>
                ))}
              </dl>

              {pieza.missing_fields.length > 0 ? (
                <div className="rounded-lg border border-warning bg-warning-container p-gutter-md text-on-warning-container">
                  <p className="text-label-lg">Datos que la fuente no trajo</p>
                  <ul className="mt-gutter-xs list-disc pl-gutter-lg text-body-sm">
                    {pieza.missing_fields.map((campo) => (
                      <li key={campo}>{etiquetaCampo(campo)}</li>
                    ))}
                  </ul>
                  <p className="mt-gutter-sm text-body-sm">
                    No se completan por suposición: una verificación que dependa de ellos no
                    es concluyente.
                  </p>
                </div>
              ) : (
                <p className="text-body-sm text-on-surface-variant">
                  La fuente trajo todos los datos de esta ficha.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-gutter-sm self-start rounded-lg border border-outline-variant bg-surface-container-lowest p-gutter-md">
              <p className="text-body-sm text-on-surface-variant">
                {textoAgregarPieza(pieza.category)}
              </p>
              <button
                type="button"
                className={claseBotonPrimario}
                onClick={() => {
                  agregarPieza(window.localStorage, pieza)
                  setAgregado(true)
                  alAgregar()
                }}
              >
                <Icono nombre={agregado ? 'check' : 'box'} className="size-5" />
                {agregado ? 'Agregado a mi configuración' : 'Agregar a mi configuración'}
              </button>
              {agregado ? (
                <>
                  <p role="status" className="text-body-sm text-success">
                    La pieza quedó en tu configuración en curso.
                  </p>
                  <Link to="/armador" className={claseBotonSecundario}>
                    Ir al armador
                    <Icono nombre="arrowRight" className="size-4" />
                  </Link>
                </>
              ) : null}
            </div>
          </div>
        )}
      </Consulta>
    </section>
  )
}
