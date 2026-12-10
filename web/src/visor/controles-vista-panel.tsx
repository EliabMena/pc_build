/**
 * Panel de controles del visor (spec 4.6, ui/l3).
 *
 * Secciones con regla de 2px: Cámara, Modo, Capas y Acciones. Solo presenta el
 * estado y avisa de cada cambio; no toca la escena ni calcula nada. Sin chips
 * ni píldoras: filas, casillas y grupos segmentados rectangulares.
 */
import { claseBotonSecundario } from '../components/ui'
import { VISTAS_CAMARA, VISTA_INICIAL, type VistaCamaraId } from './escena'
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
  vistaCamara?: VistaCamaraId
  alElegirCamara?: (vista: VistaCamaraId) => void
  animaciones?: boolean
  alAlternarAnimaciones?: (activas: boolean) => void
}

const CAPAS: readonly ControlVista[] = ['vidrio', 'cables', 'ventiladores', 'rgb']

const CLASE_OPCION =
  'inline-flex min-h-11 items-center justify-center rounded border px-gutter-xs py-gutter-xs text-label-xs transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50'

/** Etiquetas que caben en la columna de 220px; la cámara conserva su id. */
const ETIQUETA_CAMARA: Partial<Record<VistaCamaraId, string>> = {
  almacenamiento: 'Almacén',
}

const CLASE_ACTIVA = 'border-primary bg-primary text-on-primary'
const CLASE_INACTIVA =
  'border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container'

export function PanelControlesVista({
  estado,
  puedeAislar,
  alAlternar,
  alElegirVista,
  alCapturar,
  mensajeCaptura = null,
  vistaCamara = VISTA_INICIAL,
  alElegirCamara,
  animaciones = true,
  alAlternarAnimaciones,
}: PanelControlesVistaProps) {
  return (
    <section aria-label="Controles de vista" className="flex flex-col">
      <section aria-labelledby="controles-camara" className="mt-gutter-md first:mt-0">
        <h2
          id="controles-camara"
          className="border-t-2 border-outline pt-gutter-xs text-label-xs tracking-widest text-on-surface-variant uppercase"
        >
          Cámara
        </h2>
        <div role="group" aria-label="Cámaras predefinidas" className="mt-gutter-sm grid grid-cols-3 gap-gutter-xs">
          {VISTAS_CAMARA.slice(0, 6).map((vista) => {
            const activa = vista.id === vistaCamara
            return (
              <button
                key={vista.id}
                type="button"
                aria-pressed={activa}
                onClick={() => alElegirCamara?.(vista.id)}
                className={`${CLASE_OPCION} ${activa ? CLASE_ACTIVA : CLASE_INACTIVA}`}
              >
                {ETIQUETA_CAMARA[vista.id] ?? vista.etiqueta}
              </button>
            )
          })}
        </div>
        <div className="mt-gutter-xs grid grid-cols-3 gap-gutter-xs">
          {VISTAS_CAMARA.slice(6).map((vista) => {
            const activa = vista.id === vistaCamara
            return (
              <button
                key={vista.id}
                type="button"
                aria-pressed={activa}
                onClick={() => alElegirCamara?.(vista.id)}
                className={`${CLASE_OPCION} ${activa ? CLASE_ACTIVA : CLASE_INACTIVA}`}
              >
                {ETIQUETA_CAMARA[vista.id] ?? vista.etiqueta}
              </button>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="controles-modo" className="mt-gutter-md">
        <h2
          id="controles-modo"
          className="border-t-2 border-outline pt-gutter-xs text-label-xs tracking-widest text-on-surface-variant uppercase"
        >
          Modo
        </h2>
        <div role="group" aria-label="Modo de vista" className="mt-gutter-sm grid grid-cols-3 gap-gutter-xs">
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
                className={`${CLASE_OPCION} ${activa ? CLASE_ACTIVA : CLASE_INACTIVA}`}
              >
                {opcion.etiqueta}
              </button>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="controles-capas" className="mt-gutter-md">
        <h2
          id="controles-capas"
          className="border-t-2 border-outline pt-gutter-xs text-label-xs tracking-widest text-on-surface-variant uppercase"
        >
          Capas
        </h2>
        <div className="mt-gutter-sm flex flex-col">
          {CAPAS.map((control) => (
            <label
              key={control}
              className="inline-flex min-h-11 cursor-pointer items-center gap-gutter-sm text-body-sm text-on-surface has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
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
      </section>

      <section aria-labelledby="controles-acciones" className="mt-gutter-md">
        <h2
          id="controles-acciones"
          className="border-t-2 border-outline pt-gutter-xs text-label-xs tracking-widest text-on-surface-variant uppercase"
        >
          Acciones
        </h2>
        <div className="mt-gutter-sm flex flex-col">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-gutter-sm text-body-sm text-on-surface has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
            <input
              type="checkbox"
              checked={estado.giroAutomatico}
              onChange={() => alAlternar('giroAutomatico')}
              className="size-4 accent-primary"
            />
            {ETIQUETAS_CONTROL.giroAutomatico}
          </label>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-gutter-sm text-body-sm text-on-surface has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
            <input
              type="checkbox"
              checked={animaciones}
              onChange={(evento) => alAlternarAnimaciones?.(evento.target.checked)}
              className="size-4 accent-primary"
            />
            Animaciones del montaje
          </label>
          <button type="button" onClick={alCapturar} className={`${claseBotonSecundario} mt-gutter-xs w-full`}>
            Descargar captura
          </button>
          {mensajeCaptura === null ? null : (
            <p role="status" className="mt-gutter-xs text-body-sm text-on-surface-variant">
              {mensajeCaptura}
            </p>
          )}
        </div>
      </section>
    </section>
  )
}
