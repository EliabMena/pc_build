/** Íconos de la interfaz (spec 3.1). Siempre decorativos: el texto acompaña. */

export type IconoNombre =
  | 'cpu'
  | 'board'
  | 'memory'
  | 'gpu'
  | 'storage'
  | 'power'
  | 'case'
  | 'fan'
  | 'sun'
  | 'moon'
  | 'search'
  | 'close'
  | 'error'
  | 'info'
  | 'warning'
  | 'help'
  | 'arrowRight'
  | 'chart'
  | 'check'
  | 'chevronLeft'
  | 'chevronRight'
  | 'link'
  | 'box'

interface IconoProps {
  nombre: IconoNombre
  className?: string
}

/**
 * Ícono de trazo de 24×24.
 *
 * Se usa `aria-hidden` porque nunca comunica solo: cada uso lleva texto o una
 * etiqueta accesible en el control que lo contiene.
 */
export function Icono({ nombre, className = 'size-5' }: IconoProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      {trazos(nombre)}
    </svg>
  )
}

function trazos(nombre: IconoNombre) {
  switch (nombre) {
    case 'cpu':
      return (
        <>
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
          <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
        </>
      )
    case 'board':
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <rect x="7" y="8" width="5" height="5" rx="1" />
          <path d="M15 8h3M15 11h3M7 16h11" />
        </>
      )
    case 'memory':
      return (
        <>
          <rect x="2.5" y="7" width="19" height="10" rx="2" />
          <path d="M6 7v4M9.5 7v4M13 7v4M16.5 7v4M7 17v2M12 17v2M17 17v2" />
        </>
      )
    case 'gpu':
      return (
        <>
          <rect x="2.5" y="6" width="16" height="11" rx="2" />
          <circle cx="8" cy="11.5" r="2.5" />
          <circle cx="14.5" cy="11.5" r="2.5" />
          <path d="M18.5 9h3v6h-3M5 17v2.5" />
        </>
      )
    case 'storage':
      return (
        <>
          <rect x="3" y="4" width="18" height="7" rx="2" />
          <rect x="3" y="13" width="18" height="7" rx="2" />
          <path d="M7 7.5h.01M7 16.5h.01M11 7.5h7M11 16.5h7" />
        </>
      )
    case 'power':
      return <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" />
    case 'case':
      return (
        <>
          <rect x="5" y="2.5" width="14" height="19" rx="2" />
          <path d="M9 6h6M9 9.5h6" />
          <circle cx="12" cy="15.5" r="2.8" />
        </>
      )
    case 'fan':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 12c0-4 1-6 3-6s3 2 1.5 4.5M12 12c4 0 6 1 6 3s-2 3-4.5 1.5M12 12c0 4-1 6-3 6s-3-2-1.5-4.5M12 12c-4 0-6-1-6-3s2-3 4.5-1.5" />
        </>
      )
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      )
    case 'moon':
      return <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </>
      )
    case 'close':
      return <path d="M6 6l12 12M18 6 6 18" />
    case 'error':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5v5.5M12 16.5h.01" />
        </>
      )
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5.5M12 7.5h.01" />
        </>
      )
    case 'warning':
      return (
        <>
          <path d="M12 3.5 21 20H3L12 3.5Z" />
          <path d="M12 9.5v4.5M12 17h.01" />
        </>
      )
    case 'help':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.2a2.6 2.6 0 0 1 5.1.7c0 1.8-2.6 2-2.6 3.6M12 16.8h.01" />
        </>
      )
    case 'arrowRight':
      return <path d="M4 12h15M13 6l6 6-6 6" />
    case 'chart':
      return (
        <>
          <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
        </>
      )
    case 'check':
      return <path d="m4 12.5 5 5L20 6.5" />
    case 'chevronLeft':
      return <path d="m15 5-7 7 7 7" />
    case 'chevronRight':
      return <path d="m9 5 7 7-7 7" />
    case 'link':
      return (
        <>
          <path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 1 0-5.7-5.7L11.5 6.3" />
          <path d="M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 1 0 5.7 5.7l1.3-1.3" />
        </>
      )
    case 'box':
      return (
        <>
          <path d="m12 2.5 8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3L12 2.5Z" />
          <path d="m3.8 7.5 8.2 4.7 8.2-4.7M12 21v-8.8" />
        </>
      )
  }
}
