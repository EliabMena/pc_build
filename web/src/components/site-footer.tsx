/** Pie de página (spec 3.1). */
import { APP_NAME } from '../config'
import { claseContenedor } from './ui'

export function SiteFooter() {
  return (
    <footer className="mt-section border-t border-outline-variant print:hidden">
      <div
        className={`${claseContenedor} flex flex-col gap-gutter-sm py-gutter-lg text-body-sm text-on-surface-variant sm:flex-row sm:items-center sm:justify-between`}
      >
        <p>{APP_NAME} — arma y comparte tu PC sin cuenta.</p>
        <p>Precios y especificaciones provienen de dataset.</p>
      </div>
    </footer>
  )
}
