/**
 * Panel de controles del visor (spec 4.6).
 *
 * Solo presenta el estado y avisa de cada cambio; no toca la escena ni calcula
 * nada. Los interruptores y los modos usan áreas táctiles de 44 px y se
 * reparten en dos columnas en móvil para que todos los controles sean
 * alcanzables en pantalla pequeña.
 */
import { claseBotonSecundario } from '../components/ui'
import {
  ETIQUETAS_CONTROL,
  OPCIONES_VISTA,
  type ControlVista,
  type EstadoControlesVista,
  type VistaMontaje,
} from './controles-vista'

export interface PanelControlesVistaProps {
  estado: EstadoControlesVista
  /** `false` si no hay ninguna pieza que se pueda aislar. */
  puedeAislar: boolean
  alAlternar: (control: ControlVista) => void
  alElegirVista: (vista: VistaMontaje) => void
  alCapturar: () => void
  mensajeCaptura?: string | null
}

const INTERRUPTORES: readonly ControlVista[] = [
  'vidrio',
  'cables',
  'ventiladores',
  'rgb',
  'giroAutomatico',
]

export function PanelControlesVista({
  estado,
  puedeAislar,
  alAlternar,
  alElegirVista,
  alCapturar,
  mensajeCaptura = null,
}: PanelControlesVistaProps) {
  return (
    <section aria-label="Controles de vista" className="mt-gutter-sm">
      <div className="grid grid-cols-2 gap-gutter-xs sm:flex sm:flex-wrap">
        {INTERRUPTORES.map((control) => (
          <label
            key={control}
            className="inline-flex min-h-11 cursor-pointer items-center gap-gutter-xs rounded-full border border-outline-variant bg-surface-container-lowest px-gutter-sm text-label-sm text-on-surface has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
          >
            <input
              type="checkbox"
              checked={estado[control]}
              onChange={() => alAlternar(control)}
              className="size-4 accent-primary"
            />
            {ETIQUETAS_CONTROL[control]}
          </label>
        ))}
      </div>
      <div
        role="group"
        aria-label="Modo de vista"
        className="mt-gutter-xs grid grid-cols-3 gap-gutter-xs"
      >
        {OPCIONES_VISTA.map((opcion) => {
          const activa = estado.vista === opcion.id
          const deshabilitada = opcion.id === 'pieza' && !puedeAislar
          return (
            <button
              key={opcion.id}
              type="button"
              aria-pressed={activa}
              disabled={deshabilitada}
              title={deshabilitada ? 'Agrega una pieza para verla sola.' : undefined}
              onClick={() => alElegirVista(opcion.id)}
              className={`inline-flex min-h-11 items-center justify-center rounded-full border px-gutter-sm py-gutter-xs text-label-sm transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                activa
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container'
              }`}
            >
              {opcion.etiqueta}
            </button>
          )
        })}
      </div>
      <div className="mt-gutter-xs flex flex-wrap items-center gap-gutter-xs">
        <button type="button" onClick={alCapturar} className={claseBotonSecundario}>
          Descargar captura
        </button>
        {mensajeCaptura === null ? null : (
          <p role="status" className="text-body-sm text-on-surface-variant">
            {mensajeCaptura}
          </p>
        )}
      </div>
    </section>
  )
}
