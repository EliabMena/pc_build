/**
 * Entrada de enlaces guardados para la comparación (spec 3.6).
 *
 * La persona pega el enlace que comparte la configuración; la pantalla extrae
 * el identificador público. El texto técnico de la URL no se pide.
 */
import { useId, useState, type FormEvent } from 'react'
import { idsDesdeEnlaces } from '../lib/comparar'
import { claseBotonSecundario } from './ui'

interface AgregarPorEnlaceProps {
  alAgregar: (ids: string[]) => void
  compacto?: boolean
  /** Etiqueta visible del campo; por defecto depende del modo. */
  etiqueta?: string
  /** Texto del botón; por defecto depende del modo. */
  textoBoton?: string
}

const AYUDA =
  'Pega uno o varios enlaces de configuraciones guardadas. Se comparan como máximo tres.'

export function AgregarPorEnlace({
  alAgregar,
  compacto = false,
  etiqueta,
  textoBoton,
}: AgregarPorEnlaceProps) {
  const id = useId()
  const [texto, setTexto] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)

  function agregar(evento: FormEvent) {
    evento.preventDefault()
    const ids = idsDesdeEnlaces(texto)
    if (ids.length === 0) {
      setAviso('No encontramos un enlace de configuración guardada en el texto. Pega el enlace completo.')
      return
    }
    setAviso(null)
    setTexto('')
    alAgregar(ids)
  }

  const campo =
    'w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-md text-on-surface placeholder:text-on-surface-variant'

  const etiquetaCampo =
    etiqueta ?? (compacto ? 'Agregar otra configuración por enlace' : 'Enlaces guardados')
  const textoAccion = textoBoton ?? (compacto ? 'Agregar' : 'Agregar a la comparación')

  return (
    <form onSubmit={agregar} className="flex w-full flex-col gap-gutter-sm">
      <div className="flex flex-col gap-gutter-xs">
        <label htmlFor={id} className="text-body-sm text-on-surface">
          {etiquetaCampo}
        </label>
        <p
          id={`${id}-ayuda`}
          className={compacto ? 'sr-only' : 'text-body-sm text-on-surface-variant'}
        >
          {AYUDA}
        </p>
        {compacto ? (
          <div className="flex flex-col gap-gutter-xs sm:flex-row">
            <input
              id={id}
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="https://…/configuracion/…"
              aria-describedby={`${id}-ayuda`}
              className={`min-h-11 ${campo}`}
            />
            <button
              type="submit"
              className={`${claseBotonSecundario} shrink-0`}
              disabled={texto.trim() === ''}
            >
              {textoAccion}
            </button>
          </div>
        ) : (
          <>
            <textarea
              id={id}
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="https://…/configuracion/…"
              rows={3}
              aria-describedby={`${id}-ayuda`}
              className={`min-h-11 resize-y p-gutter-sm ${campo}`}
            />
            <button
              type="submit"
              className={`${claseBotonSecundario} w-fit`}
              disabled={texto.trim() === ''}
            >
              {textoAccion}
            </button>
          </>
        )}
      </div>
      {aviso === null ? null : (
        <p role="alert" className="text-body-sm text-warning">
          {aviso}
        </p>
      )}
    </form>
  )
}
