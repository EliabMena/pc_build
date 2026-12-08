import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  useCatalogo,
  useCompatibilidadCandidatos,
  useComponente,
} from '../api/queries'
import { Consulta, EstadoVacio } from '../components/data-state'
import { Icono } from '../components/icon'
import { PageHeader } from '../components/page-header'
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseInsignia,
  claseTarjeta,
} from '../components/ui'
import { CATEGORIAS, nombreCategoria } from '../lib/categories'
import {
  categoriaAceptaRam,
  categoriaAceptaSocket,
  ordenDesdeValor,
  parsearFiltrosCatalogo,
  valorOrden,
  type FiltrosUrlCatalogo,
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

const TAMANO_PAGINA = 12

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

function textoDe(datos: FormData, nombre: string): string | undefined {
  const valor = datos.get(nombre)
  if (typeof valor !== 'string') {
    return undefined
  }
  const limpio = valor.trim()
  return limpio === '' ? undefined : limpio
}

function precioDe(datos: FormData, nombre: string): number | undefined {
  const valor = textoDe(datos, nombre)
  if (valor === undefined) {
    return undefined
  }
  const numero = Number(valor)
  return Number.isFinite(numero) && numero >= 0 ? numero : Number.NaN
}

function Catalogo() {
  const busqueda = Route.useSearch()
  const navegar = Route.useNavigate()
  const [errorFiltros, setErrorFiltros] = useState<string | undefined>(undefined)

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

  function quitarFiltro(clave: ClaveFiltro) {
    void navegar({
      search: (anterior) => {
        const siguiente: FiltrosUrlCatalogo = {
          ...anterior,
          pagina: undefined,
          pieza: undefined,
        }
        delete siguiente[clave]
        return siguiente
      },
    })
  }

  function limpiarFiltros() {
    void navegar({
      search: (anterior) => ({
        categoria: anterior.categoria,
        orden: anterior.orden,
        dir: anterior.dir,
      }),
    })
  }

  function aplicarFiltros(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const datos = new FormData(evento.currentTarget)
    const minimo = precioDe(datos, 'min')
    const maximo = precioDe(datos, 'max')

    if (
      (minimo !== undefined && Number.isNaN(minimo)) ||
      (maximo !== undefined && Number.isNaN(maximo))
    ) {
      setErrorFiltros('Escribe precios válidos, sin letras ni signos.')
      return
    }
    if (minimo !== undefined && maximo !== undefined && minimo > maximo) {
      setErrorFiltros('El precio mínimo no puede ser mayor que el máximo.')
      return
    }

    const orden = ordenDesdeValor(String(datos.get('orden') ?? 'name-asc'))
    setErrorFiltros(undefined)

    void navegar({
      search: (anterior) => ({
        ...anterior,
        q: textoDe(datos, 'q'),
        marca: textoDe(datos, 'marca'),
        socket: categoriaAceptaSocket(categoria) ? textoDe(datos, 'socket') : undefined,
        ram: categoriaAceptaRam(categoria) ? textoDe(datos, 'ram') : undefined,
        min: minimo,
        max: maximo,
        orden: orden?.orden,
        dir: orden?.dir,
        pagina: undefined,
        pieza: undefined,
      }),
    })
  }

  function abrirFicha(id: number) {
    void navegar({ search: (anterior) => ({ ...anterior, pieza: id }) })
  }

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
                    onClick={() =>
                      void navegar({
                        search: (anterior) => ({
                          ...anterior,
                          categoria: item.id,
                          socket: undefined,
                          ram: undefined,
                          pagina: undefined,
                          pieza: undefined,
                        }),
                      })
                    }
                    className={`inline-flex min-h-11 items-center gap-gutter-xs rounded-full px-gutter-md text-label-lg transition-colors duration-150 ${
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

        <form
          key={`${categoria}|${busqueda.q ?? ''}|${busqueda.marca ?? ''}|${
            busqueda.socket ?? ''
          }|${busqueda.ram ?? ''}|${busqueda.min ?? ''}|${busqueda.max ?? ''}|${valorOrden(
            busqueda,
          )}`}
          className="flex flex-col gap-gutter-md rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md"
          onSubmit={aplicarFiltros}
          onInput={() => setErrorFiltros(undefined)}
        >
          <div>
            <label
              htmlFor="buscar-pieza"
              className="mb-gutter-xs block text-label-lg text-on-surface"
            >
              Buscar en {nombreCategoriaActual.toLowerCase()}
            </label>
            <div className="relative">
              <Icono
                nombre="search"
                className="pointer-events-none absolute top-1/2 left-gutter-md size-5 -translate-y-1/2 text-on-surface-variant"
              />
              <input
                id="buscar-pieza"
                name="q"
                type="search"
                defaultValue={busqueda.q ?? ''}
                placeholder="Nombre o marca de la pieza"
                className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest pr-gutter-md pl-gutter-xl text-body-md text-on-surface placeholder:text-on-surface-variant"
              />
            </div>
          </div>

          <fieldset className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-gutter-sm text-label-lg text-on-surface">Filtros</legend>

            <div>
              <label htmlFor="filtro-marca" className="mb-gutter-xs block text-body-sm">
                Marca
              </label>
              <input
                id="filtro-marca"
                name="marca"
                type="search"
                defaultValue={busqueda.marca ?? ''}
                placeholder="Marca exacta"
                className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface placeholder:text-on-surface-variant"
              />
            </div>
            {categoriaAceptaSocket(categoria) ? (
              <div>
                <label htmlFor="filtro-socket" className="mb-gutter-xs block text-body-sm">
                  Socket
                </label>
                <input
                  id="filtro-socket"
                  name="socket"
                  type="search"
                  defaultValue={busqueda.socket ?? ''}
                  placeholder="Socket exacto"
                  className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface placeholder:text-on-surface-variant"
                />
              </div>
            ) : null}

            {categoriaAceptaRam(categoria) ? (
              <div>
                <label htmlFor="filtro-ram" className="mb-gutter-xs block text-body-sm">
                  Tipo de memoria
                </label>
                <input
                  id="filtro-ram"
                  name="ram"
                  type="search"
                  defaultValue={busqueda.ram ?? ''}
                  placeholder="Tipo exacto"
                  className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface placeholder:text-on-surface-variant"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor="filtro-min" className="mb-gutter-xs block text-body-sm">
                Precio mínimo (USD)
              </label>
              <input
                id="filtro-min"
                name="min"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                defaultValue={busqueda.min ?? ''}
                className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="filtro-max" className="mb-gutter-xs block text-body-sm">
                Precio máximo (USD)
              </label>
              <input
                id="filtro-max"
                name="max"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                defaultValue={busqueda.max ?? ''}
                className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="filtro-orden" className="mb-gutter-xs block text-body-sm">
                Ordenar por
              </label>
              <select
                id="filtro-orden"
                name="orden"
                defaultValue={valorOrden(busqueda)}
                className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface"
              >
                <option value="name-asc">Nombre (A–Z)</option>
                <option value="name-desc">Nombre (Z–A)</option>
                <option value="price-asc">Precio (menor a mayor)</option>
                <option value="price-desc">Precio (mayor a menor)</option>
              </select>
            </div>
          </fieldset>

          <p className="text-body-sm text-on-surface-variant">
            La marca, el socket y el tipo de memoria se comparan de forma exacta con los valores
            del dataset. El precio se expresa en USD.
          </p>

          {errorFiltros !== undefined ? (
            <p role="alert" className="text-body-sm text-error">
              {errorFiltros}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-gutter-sm">
            <button type="submit" className={claseBotonSecundario}>
              Aplicar filtros
            </button>
            {chips.length > 0 ? (
              <button type="button" className={claseBotonSecundario} onClick={limpiarFiltros}>
                Limpiar filtros
              </button>
            ) : null}
          </div>

          {chips.length > 0 ? (
            <ul aria-label="Filtros activos" className="flex flex-wrap gap-gutter-sm">
              {chips.map((chip) => (
                <li key={chip.clave}>
                  <button
                    type="button"
                    onClick={() => quitarFiltro(chip.clave)}
                    className={`${claseInsignia} min-h-9 border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high`}
                    aria-label={`Quitar filtro ${chip.etiqueta}`}
                  >
                    {chip.etiqueta}
                    <Icono nombre="close" className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </form>

        {configuracionEnCurso.length > 0 ? (
          <div className="flex flex-col gap-gutter-sm rounded-xl border border-outline-variant bg-surface-container-lowest p-gutter-md">
            <label className="flex items-start gap-gutter-sm">
              <input
                type="checkbox"
                checked={busqueda.soloCompatible === true}
                onChange={(evento) =>
                  void navegar({
                    search: (anterior) => ({
                      ...anterior,
                      soloCompatible: evento.target.checked ? true : undefined,
                      pagina: undefined,
                      pieza: undefined,
                    }),
                  })
                }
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
                            onClick={() =>
                              void navegar({
                                search: (anterior) => ({
                                  ...anterior,
                                  soloCompatible: undefined,
                                  pagina: undefined,
                                  pieza: undefined,
                                }),
                              })
                            }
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
                    <ul className="grid gap-gutter-md sm:grid-cols-2 lg:grid-cols-3">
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

                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-xl border border-outline-variant p-gutter-sm">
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
                          onClick={() =>
                            void navegar({
                              search: (anterior) => ({
                                ...anterior,
                                pagina: Math.max(1, resultado.page - 1),
                                pieza: undefined,
                              }),
                            })
                          }
                        >
                          <Icono nombre="chevronLeft" className="size-4" />
                          Anterior
                        </button>
                        <button
                          type="button"
                          disabled={resultado.page >= totalPaginas || consulta.isFetching}
                          className={claseBotonSecundario}
                          onClick={() =>
                            void navegar({
                              search: (anterior) => ({
                                ...anterior,
                                pagina: resultado.page + 1,
                                pieza: undefined,
                              }),
                            })
                          }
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
          <div className="grid gap-gutter-lg lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="flex flex-col gap-gutter-md">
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

              {pieza.model_key !== null && pieza.model_key !== undefined ? (
                <p className="text-body-sm text-on-surface-variant">
                  Modelo 3D asignado: <span className="text-on-surface">{pieza.model_key}</span>
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-lowest p-gutter-md">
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
