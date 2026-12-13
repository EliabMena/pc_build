import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useJuegosFps, useSimulacionFps } from "../api/queries";
import { PanelFps } from "../components/fps-panel";
import { Icono } from "../components/icon";
import { PageHeader } from "../components/page-header";
import { claseBotonPrimario, claseBotonSecundario } from "../components/ui";
import { nombreCategoria, type Categoria } from "../lib/categories";
import {
  CALIDADES,
  pasoPanelFps,
  RESOLUCIONES,
  solicitudSimulacion,
  textoPiezasFaltantes,
} from "../lib/fps";
import {
  leerPiezas,
  CLAVE_MI_CONFIGURACION,
  type PiezaElegida,
} from "../lib/mi-configuracion";

export const Route = createFileRoute("/fps")({
  component: PanelFpsRuta,
});

function PanelFpsRuta() {
  const [piezas, setPiezas] = useState<PiezaElegida[]>([]);
  const [listo, setListo] = useState(false);
  const [juegos, setJuegos] = useState<string[]>([]);
  const [textoJuego, setTextoJuego] = useState("");
  const catalogo = useJuegosFps();
  const [resolucion, setResolucion] = useState<string>("1080p");
  const [calidad, setCalidad] = useState<string>("high");

  useEffect(() => {
    setPiezas(leerPiezas(window.localStorage));
    setListo(true);
    const sincronizar = (evento: StorageEvent) => {
      if (evento.key === CLAVE_MI_CONFIGURACION) {
        setPiezas(leerPiezas(window.localStorage));
      }
    };
    window.addEventListener("storage", sincronizar);
    return () => window.removeEventListener("storage", sincronizar);
  }, []);

  const solicitud = useMemo(
    () => solicitudSimulacion(piezas, juegos, resolucion, calidad),
    [piezas, juegos, resolucion, calidad],
  );

  const consulta = useSimulacionFps(solicitud, listo && juegos.length > 0);
  const estado = consulta.isError
    ? "error"
    : consulta.isFetching && consulta.data === undefined
      ? "cargando"
      : undefined;

  const cpu = piezas.find((pieza) => pieza.category === "cpu");
  const gpu = piezas.find((pieza) => pieza.category === "gpu");
  const faltantes: Categoria[] = [];
  if (cpu === undefined) {
    faltantes.push("cpu");
  }
  if (gpu === undefined) {
    faltantes.push("gpu");
  }

  const paso = pasoPanelFps(faltantes, juegos);

  function agregar(juego: string) {
    if (!catalogo.data?.games.includes(juego)) return;
    setJuegos((actuales) => actuales.includes(juego) ? actuales : [...actuales, juego]);
  }

  function quitar(juego: string) {
    setJuegos((actuales) => actuales.filter((actual) => actual !== juego));
  }

  return (
    <div>
      <PageHeader
        compacta
        titulo="Panel de FPS"
        descripcion="La API estima el rango de FPS de tu configuración en curso. Elige juegos, resolución y calidad; el panel solo muestra su respuesta."
      />

      <div className="grid border border-outline-variant bg-surface-container-lowest lg:grid-cols-[minmax(18rem,1fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col border-b border-outline-variant bg-surface lg:border-r lg:border-b-0">
          <section aria-labelledby="piezas-fps" className="p-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <h2 id="piezas-fps" className="text-title-md text-on-surface">
                <span
                  aria-hidden="true"
                  className="mr-gutter-sm font-mono text-label-sm text-on-surface-variant"
                >
                  01
                </span>
                Configuración
              </h2>
              {paso === "completar-piezas" ? null : (
                <Link
                  to="/armador"
                  className="inline-flex min-h-11 items-center text-label-sm text-on-surface-variant underline underline-offset-4 hover:text-on-surface"
                >
                  Abrir armador
                </Link>
              )}
            </div>

            <dl className="mt-gutter-sm flex flex-col">
              <FilaPieza etiqueta={nombreCategoria("cpu")} nombre={cpu?.name} />
              <FilaPieza etiqueta={nombreCategoria("gpu")} nombre={gpu?.name} />
            </dl>

            {faltantes.length > 0 ? (
              <div className="mt-gutter-md flex flex-col items-start gap-gutter-sm">
                <p className="flex items-center gap-gutter-xs text-body-sm text-on-surface">
                  <Icono
                    nombre="warning"
                    className="size-4 shrink-0 text-warning"
                  />
                  Falta: {textoPiezasFaltantes(faltantes)}.
                </p>
                <Link to="/armador" className={claseBotonPrimario}>
                  Completar en el armador
                  <Icono nombre="arrowRight" className="size-4" />
                </Link>
              </div>
            ) : (
              <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
                Solo la CPU y la GPU influyen en la estimación.
              </p>
            )}
          </section>

          <FormularioJuegos
            juegos={juegos}
            textoJuego={textoJuego}
            resolucion={resolucion}
            calidad={calidad}
            catalogo={catalogo.data?.games ?? []}
            estadoCatalogo={catalogo.isError
              ? catalogo.data ? "error-actualizacion" : "error"
              : catalogo.isPending ? "cargando" : undefined}
            onReintentar={() => { void catalogo.refetch(); }}
            onTextoJuego={setTextoJuego}
            onAgregar={agregar}
            onQuitar={quitar}
            onResolucion={setResolucion}
            onCalidad={setCalidad}
          />
        </div>

        <section
          aria-labelledby="resultados-fps"
          className="flex min-w-0 flex-col"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm border-b border-outline-variant p-gutter-md">
            <h2 id="resultados-fps" className="text-title-md text-on-surface">
              <span
                aria-hidden="true"
                className="mr-gutter-sm font-mono text-label-sm text-on-surface-variant"
              >
                03
              </span>
              Resultados
            </h2>
            {juegos.length > 0 ? (
              <p className="font-mono text-label-sm text-on-surface-variant">
                {juegos.length === 1 ? "1 juego" : `${juegos.length} juegos`}
              </p>
            ) : null}
          </div>
          <PanelFps
            informe={consulta.data ?? null}
            estado={estado}
            error={consulta.error}
            onReintentar={() => {
              void consulta.refetch();
            }}
          />
        </section>
      </div>
    </div>
  );
}

export interface FormularioJuegosProps {
  juegos: readonly string[];
  textoJuego: string;
  resolucion: string;
  calidad: string;
  catalogo: readonly string[];
  estadoCatalogo?: "cargando" | "error" | "error-actualizacion";
  onReintentar?: () => void;
  onTextoJuego: (texto: string) => void;
  onAgregar: (juego: string) => void;
  onQuitar: (juego: string) => void;
  onResolucion: (resolucion: string) => void;
  onCalidad: (calidad: string) => void;
}

/** Selección de juegos y ajustes; disponible con o sin CPU/GPU. */
export function FormularioJuegos({
  juegos,
  textoJuego,
  resolucion,
  calidad,
  catalogo,
  estadoCatalogo,
  onReintentar,
  onTextoJuego,
  onAgregar,
  onQuitar,
  onResolucion,
  onCalidad,
}: FormularioJuegosProps) {
  const visibles = catalogo.filter((juego) =>
    juego.toLocaleLowerCase().includes(textoJuego.trim().toLocaleLowerCase()),
  );

  return (
    <section
      aria-labelledby="opciones-fps"
      className="border-t border-outline-variant p-gutter-md"
    >
      <h2 id="opciones-fps" className="text-title-md text-on-surface">
        <span
          aria-hidden="true"
          className="mr-gutter-sm font-mono text-label-sm text-on-surface-variant"
        >
          02
        </span>
        Juegos y ajustes
      </h2>

      <div className="mt-gutter-sm flex flex-col gap-gutter-sm">
        <div className="flex flex-col gap-gutter-xs">
          <label htmlFor="juego-fps" className="text-body-sm text-on-surface">
            Buscar juegos
          </label>
          <div className="flex gap-gutter-xs">
            <input
              id="juego-fps"
              type="search"
              aria-describedby="ayuda-juegos-fps"
              value={textoJuego}
              onChange={(evento) => onTextoJuego(evento.target.value)}
              placeholder="Nombre del juego"
              autoComplete="off"
              className="min-h-11 w-full min-w-0 rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface placeholder:text-on-surface-variant"
            />
          </div>
        </div>
        <p id="ayuda-juegos-fps" className="text-label-xs text-on-surface-variant">
          Puedes elegir varios juegos. Estar en el catálogo no garantiza datos de FPS para tu configuración.
        </p>
        {estadoCatalogo === "cargando" ? (
          <p role="status" className="text-body-sm text-on-surface-variant">Cargando juegos…</p>
        ) : estadoCatalogo === "error" ? (
          <div role="alert" className="flex flex-col items-start gap-gutter-sm text-body-sm text-on-surface">
            <p>No se pudo cargar el catálogo de juegos. Inténtalo de nuevo.</p>
            <button type="button" className={claseBotonSecundario} onClick={onReintentar}>Reintentar</button>
          </div>
        ) : null}
        {estadoCatalogo === "error-actualizacion" ? (
          <div role="alert" className="flex flex-wrap items-center gap-gutter-sm text-body-sm text-on-surface">
            <p>No se pudo actualizar el catálogo de juegos. Puedes seguir usando los juegos disponibles.</p>
            <button type="button" className={claseBotonSecundario} onClick={onReintentar}>Reintentar</button>
          </div>
        ) : null}
        {estadoCatalogo === "cargando" || estadoCatalogo === "error" ? null : catalogo.length === 0 ? (
          <p role="status" className="text-body-sm text-on-surface-variant">No hay juegos disponibles en el catálogo.</p>
        ) : (
          <fieldset className="min-w-0">
            <legend className="mb-gutter-xs text-label-sm text-on-surface">Juegos del catálogo</legend>
            <p role="status" className="mb-gutter-xs text-label-xs text-on-surface-variant">
              {visibles.length === 0 ? "No hay coincidencias. Prueba otra búsqueda." : `${visibles.length} juegos encontrados`}
            </p>
            <div className="max-h-64 overflow-y-auto border-t border-outline-variant">
              {visibles.map((juego) => (
                <label key={juego} className="flex min-h-11 cursor-pointer items-center gap-gutter-sm border-b border-outline-variant px-gutter-xs py-gutter-sm text-body-sm text-on-surface hover:bg-surface-container-high">
                  <input type="checkbox" checked={juegos.includes(juego)}
                    onChange={(evento) => evento.target.checked ? onAgregar(juego) : onQuitar(juego)}
                    className="size-4 shrink-0 accent-primary" />
                  <span className="min-w-0 break-words">{juego}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>

      {juegos.length === 0 ? (
        <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
          Elige uno o varios juegos para estimar sus FPS.
        </p>
      ) : (
        <>
          <ul
            aria-label="Juegos elegidos"
            className="mt-gutter-sm flex flex-col border-t border-outline-variant"
          >
            {juegos.map((juego) => (
              <li
                key={juego}
                className="flex items-center justify-between gap-gutter-sm border-b border-outline-variant py-gutter-xs"
              >
                <span className="min-w-0 break-words text-body-sm text-on-surface">
                  {juego}
                </span>
                <button
                  type="button"
                  aria-label={`Quitar ${juego}`}
                  className="inline-flex size-11 shrink-0 items-center justify-center text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                  onClick={() => onQuitar(juego)}
                >
                  <Icono nombre="close" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-gutter-xs text-label-xs text-on-surface-variant">
            El panel se actualiza al cambiar juegos, resolución o calidad.
          </p>
        </>
      )}

      <div className="mt-gutter-md grid gap-gutter-sm sm:grid-cols-2">
        <label className="flex flex-col gap-gutter-xs text-body-sm text-on-surface">
          Resolución
          <select
            value={resolucion}
            onChange={(evento) => onResolucion(evento.target.value)}
            className="min-h-11 min-w-0 rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm font-mono text-body-md text-on-surface"
          >
            {RESOLUCIONES.map((opcion) => (
              <option key={opcion.valor} value={opcion.valor}>
                {opcion.etiqueta}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-gutter-xs text-body-sm text-on-surface">
          Calidad
          <select
            value={calidad}
            onChange={(evento) => onCalidad(evento.target.value)}
            className="min-h-11 min-w-0 rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm font-mono text-body-md text-on-surface"
          >
            {CALIDADES.map((opcion) => (
              <option key={opcion.valor} value={opcion.valor}>
                {opcion.etiqueta}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

function FilaPieza({
  etiqueta,
  nombre,
}: {
  etiqueta: string;
  nombre?: string;
}) {
  const falta = nombre === undefined;

  return (
    <div className="flex items-baseline justify-between gap-gutter-sm border-b border-outline-variant py-gutter-xs">
      <dt className="text-label-sm text-on-surface-variant uppercase">
        {etiqueta}
      </dt>
      <dd
        className={`flex min-w-0 items-center justify-end gap-gutter-xs break-words text-right font-mono text-body-sm ${
          falta ? "text-warning" : "text-on-surface"
        }`}
      >
        {falta ? (
          <>
            <Icono nombre="warning" className="size-4 shrink-0" />
            Sin elegir
          </>
        ) : (
          nombre
        )}
      </dd>
    </div>
  );
}
