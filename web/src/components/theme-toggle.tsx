/** Botón de tema claro/oscuro (spec 3.1). */
import { useEffect, useState } from 'react'
import { THEME_STORAGE_KEY, themeToggleLabel, toggleTheme, type ResolvedTheme } from '../lib/theme'
import { Icono } from './icon'

function temaActual(): ResolvedTheme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

/** Alterna el tema y guarda la elección en el navegador. */
export function ThemeToggle() {
  const [tema, setTema] = useState<ResolvedTheme | null>(null)

  useEffect(() => {
    setTema(temaActual())

    const sincronizar = () => setTema(temaActual())
    const medios = window.matchMedia('(prefers-color-scheme: dark)')
    const alCambiarSistema = () => {
      try {
        if (localStorage.getItem(THEME_STORAGE_KEY) === null) {
          setTema(temaActual())
        }
      } catch {
        setTema(temaActual())
      }
    }

    window.addEventListener('storage', sincronizar)
    medios.addEventListener('change', alCambiarSistema)
    return () => {
      window.removeEventListener('storage', sincronizar)
      medios.removeEventListener('change', alCambiarSistema)
    }
  }, [])

  const alternar = () => {
    const siguiente = toggleTheme(tema ?? temaActual())
    document.documentElement.classList.toggle('dark', siguiente === 'dark')
    try {
      localStorage.setItem(THEME_STORAGE_KEY, siguiente)
    } catch {
      // Sin almacenamiento la elección dura la sesión actual.
    }
    setTema(siguiente)
  }

  const etiqueta = tema === null ? 'Cambiar tema' : themeToggleLabel(tema)

  return (
    <button
      type="button"
      onClick={alternar}
      aria-label={etiqueta}
      title={etiqueta}
      className="inline-flex size-11 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface transition-colors duration-150 hover:bg-surface-container"
    >
      <Icono nombre={tema === 'dark' ? 'sun' : 'moon'} className="size-5" />
    </button>
  )
}
