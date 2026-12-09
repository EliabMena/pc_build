/**
 * Enlace público de una configuración en un campo de solo lectura.
 *
 * Se muestra cuando copiar al portapapeles falla: el enlace queda visible y
 * seleccionable para copiarlo a mano.
 */
interface CampoEnlaceProps {
  enlace: string
}

export function CampoEnlace({ enlace }: CampoEnlaceProps) {
  return (
    <input
      type="text"
      readOnly
      aria-label="Enlace de la configuración"
      value={enlace}
      onFocus={(evento) => evento.currentTarget.select()}
      className="min-h-11 w-full rounded border border-outline-variant bg-surface-container-lowest px-gutter-sm text-body-sm text-on-surface"
    />
  )
}
