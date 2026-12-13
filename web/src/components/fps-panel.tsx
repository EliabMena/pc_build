/**
 * Panel de FPS (spec 3.5).
 *
 * Solo presenta el informe del simulador: rango, etiqueta "Estimado",
 * confianza, clasificación, cuello de botella y datos faltantes. La web no
 * estima FPS: si la API no devuelve rango y etiqueta, aquí no aparece un FPS.
 */
import { mensajeDeError } from "../api/errors";
import {
  etiquetaClasificacion,
  etiquetaConfianza,
  etiquetaCuello,
  etiquetaOrigen,
  NOTA_ESTIMACION,
  pasoClasificacion,
  textoRangoFps,
  type Classification,
  type GameEstimate,
  type SimulationReport,
} from "../lib/fps";
import { AvisoPiezasFaltantes } from "./aviso-piezas-faltantes";
import { Icono, type IconoNombre } from "./icon";
import { claseBotonSecundario } from "./ui";

type EstadoPanel = "cargando" | "error";

interface PanelFpsProps {
  informe: SimulationReport | null;
  estado?: EstadoPanel;
  /** Fallo de la consulta; su mensaje de usuario solo existe si la API lo envía. */
  error?: unknown;
  onReintentar?: () => void;
}

const MENSAJE_VACIO = "Elige al menos un juego para ver su rango estimado.";

const PASOS_CLASIFICACION = [
  "Injugable",
  "Jugable",
  "Fluido",
  "Alta tasa de refresco",
] as const;

const ESTILO_CLASIFICACION: Record<
  Classification,
  { relleno: string; texto: string; icono: IconoNombre }
> = {
  injugable: { relleno: "bg-error", texto: "text-error", icono: "error" },
  jugable: { relleno: "bg-warning", texto: "text-warning", icono: "info" },
  fluido: { relleno: "bg-success", texto: "text-success", icono: "check" },
  alta_tasa_refresco: {
    relleno: "bg-info",
    texto: "text-info",
    icono: "chart",
  },
};

/** Resultado del simulador para los juegos elegidos. */
export function PanelFps({
  informe,
  estado,
  error,
  onReintentar,
}: PanelFpsProps) {
  const notas =
    informe === null
      ? [NOTA_ESTIMACION]
      : [...new Set([NOTA_ESTIMACION, ...informe.notes])];

  return (
    <div className="flex min-w-0 flex-col">
      {contenido(estado, informe, error, onReintentar)}

      <section
        aria-labelledby="notas-fps"
        className="border-t border-outline-variant p-gutter-md"
      >
        <h3
          id="notas-fps"
          className="text-label-sm text-on-surface-variant uppercase"
        >
          Sobre estos valores
        </h3>
        <ul className="mt-gutter-xs flex list-disc flex-col gap-gutter-xs pl-gutter-lg text-body-sm text-on-surface-variant">
          {notas.map((nota) => (
            <li key={nota}>{nota}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function contenido(
  estado: EstadoPanel | undefined,
  informe: SimulationReport | null,
  error: unknown,
  onReintentar: (() => void) | undefined,
) {
  if (estado === "cargando") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-gutter-sm bg-surface-container-lowest p-gutter-md text-body-sm text-on-surface-variant"
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 bg-primary motion-safe:animate-pulse"
        />
        <span>Estimando FPS…</span>
      </div>
    );
  }

  if (estado === "error") {
    // `ErrorBody.message` es el texto de usuario de la API; `mensajeDeError`
    // traduce fallos de red sin mostrar detalle técnico. Sin error disponible
    // queda la indicación genérica de conexión.
    const detalle =
      error === undefined
        ? "Revisa la conexión e inténtalo de nuevo."
        : mensajeDeError(error);

    return (
      <div
        role="alert"
        className="flex flex-col gap-gutter-sm border border-error border-l-2 bg-error-container p-gutter-md text-on-error-container"
      >
        <div className="flex items-start gap-gutter-sm">
          <Icono nombre="error" className="mt-gutter-xs size-5 shrink-0" />
          <div>
            <p className="text-body-sm font-semibold">
              No se pudieron estimar los FPS
            </p>
            <p className="mt-gutter-xs text-body-sm">{detalle}</p>
          </div>
        </div>
        {onReintentar === undefined ? null : (
          <button
            type="button"
            className={`${claseBotonSecundario} w-fit`}
            onClick={onReintentar}
          >
            Reintentar
          </button>
        )}
      </div>
    );
  }

  if (informe === null) {
    return (
      <div className="flex min-h-48 items-center bg-surface-container-lowest p-gutter-md">
        <p className="text-body-sm text-on-surface-variant">{MENSAJE_VACIO}</p>
      </div>
    );
  }

  return (
    <>
      <AvisoPiezasFaltantes faltantes={informe.missing} />

      {informe.results.length === 0 ? (
        <p className="bg-surface-container-lowest p-gutter-md text-body-sm text-on-surface-variant">
          La API no devolvió resultados para los juegos elegidos.
        </p>
      ) : (
        <ul className="bg-surface-container-lowest">
          {informe.results.map((resultado) => (
            <li
              key={resultado.game}
              className="border-b border-outline-variant last:border-b-0"
            >
              <ResultadoJuego resultado={resultado} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ResultadoJuego({ resultado }: { resultado: GameEstimate }) {
  const fps = resultado.fps;
  const etiqueta = resultado.label;
  const tieneFps = fps != null && etiqueta != null;

  return (
    <article className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline-variant p-gutter-md">
        <h3 className="text-title-md break-words text-on-surface">
          {resultado.game}
        </h3>
        {tieneFps ? (
          <span className="font-mono text-label-sm text-on-surface-variant uppercase">
            {etiqueta}
          </span>
        ) : (
          <span className="font-mono text-label-sm text-on-surface-variant">
            Sin datos suficientes
          </span>
        )}
      </div>

      {tieneFps && fps != null ? (
        <>
          <div className="grid border-b border-outline-variant sm:grid-cols-2">
            <div className="bg-on-accent p-gutter-md text-accent">
              <p className="text-label-xs uppercase">Rango estimado</p>
              <p className="mt-gutter-sm break-words font-mono text-headline-md text-accent tabular-nums">
                {textoRangoFps(fps)}
              </p>
            </div>
            <p className="flex items-center p-gutter-md font-mono text-label-sm text-on-surface-variant">
              {etiquetaOrigen(resultado.origin)}
              {resultado.confidence != null
                ? ` · ${etiquetaConfianza(resultado.confidence)}`
                : " · Confianza no informada"}
            </p>
          </div>

          {resultado.classification != null ? (
            <BarraClasificacion clasificacion={resultado.classification} />
          ) : null}

          {resultado.bottleneck != null ? (
            <p className="border-t border-outline-variant px-gutter-md py-gutter-sm font-mono text-body-sm text-on-surface">
              <span className="text-on-surface-variant">
                Cuello de botella:{" "}
              </span>
              {etiquetaCuello(resultado.bottleneck)}
            </p>
          ) : null}
        </>
      ) : null}

      {resultado.bottleneck_note ? (
        <p className="px-gutter-md py-gutter-sm text-body-sm text-on-surface-variant">
          {resultado.bottleneck_note}
        </p>
      ) : null}
      {/*
        `message` es la única fuente del motivo que da la API. El contrato no
        separa el motivo de las piezas faltantes, así que no se intenta
        deducir redundancia: se conserva el mensaje completo del backend.
      */}
      {resultado.message ? (
        <p className="px-gutter-md py-gutter-sm text-body-sm text-on-surface-variant">
          {resultado.message}
        </p>
      ) : null}
    </article>
  );
}

function BarraClasificacion({
  clasificacion,
}: {
  clasificacion: NonNullable<GameEstimate["classification"]>;
}) {
  const activo = pasoClasificacion(clasificacion);
  const estilo = ESTILO_CLASIFICACION[clasificacion];

  return (
    <div
      data-barra-clasificacion="true"
      className="flex flex-col gap-gutter-sm p-gutter-md"
    >
      <div aria-hidden="true" className="flex gap-gutter-xs">
        {PASOS_CLASIFICACION.map((paso, indice) => (
          <span
            key={paso}
            aria-hidden="true"
            className={`h-2 flex-1 ${
              indice <= activo ? estilo.relleno : "bg-surface-container-high"
            }`}
          />
        ))}
      </div>
      <p
        className={`flex items-center gap-gutter-xs text-label-sm ${estilo.texto}`}
      >
        <Icono nombre={estilo.icono} className="size-4" />
        {etiquetaClasificacion(clasificacion)}
      </p>
    </div>
  );
}
