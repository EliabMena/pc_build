/** Cabecera y navegación principal (spec 3.1). */
import { Link } from '@tanstack/react-router'
import { APP_NAME } from '../config'
import { ThemeToggle } from './theme-toggle'
import { claseContenedor, claseEnlaceNav } from './ui'

const ENLACES = [
  { to: '/', etiqueta: 'Inicio' },
  { to: '/catalogo', etiqueta: 'Catálogo' },
  { to: '/armador', etiqueta: 'Armador' },
  { to: '/fps', etiqueta: 'FPS' },
  { to: '/comparar', etiqueta: 'Comparar' },
  { to: '/dashboard', etiqueta: 'Dashboard' },
] as const

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-outline-variant bg-background print:hidden">
      <div
        className={`${claseContenedor} flex flex-wrap items-center gap-gutter-sm py-gutter-sm`}
      >
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-gutter-sm rounded text-title-md text-on-surface"
          aria-label={`${APP_NAME}, ir al inicio`}
        >
          <span
            aria-hidden="true"
            className="inline-block size-3 rounded-sm bg-brand-orange"
          />
          <span>{APP_NAME}</span>
        </Link>

        <div className="ml-auto flex items-center gap-gutter-sm md:order-last">
          <ThemeToggle />
        </div>

        <nav
          aria-label="Secciones"
          className="order-3 w-full md:order-none md:ml-auto md:w-auto"
        >
          <ul className="flex flex-wrap items-center border-l border-outline-variant">
            {ENLACES.map((enlace) => (
              <li key={enlace.to} className="border-r border-outline-variant">
                <Link
                  to={enlace.to}
                  className={claseEnlaceNav}
                  activeOptions={{ exact: enlace.to === '/' }}
                  activeProps={{ className: 'chamfer-sm bg-primary text-on-primary' }}
                  inactiveProps={{
                    className:
                      'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
                  }}
                >
                  {enlace.etiqueta}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  )
}
