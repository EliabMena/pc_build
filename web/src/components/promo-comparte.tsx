/** Bloque promocional para compartir una configuración (revisión UI, lote 1). */
import type { ReactNode } from 'react'

interface PromoComparteProps {
  accion: ReactNode
}

export function PromoComparte({ accion }: PromoComparteProps) {
  return (
    <section
      aria-labelledby="comparte"
      className="rounded-hero bg-inverse-surface p-gutter-xl text-inverse-on-surface sm:p-section"
    >
      <div className="flex max-w-2xl flex-col gap-gutter-md">
        <h2 id="comparte" className="text-headline-lg-mobile md:text-headline-lg">
          Comparte tu configuración con un enlace.
        </h2>
        <p className="text-body-md text-inverse-on-surface">
          Sin cuenta y sin datos personales. Quien abra el enlace verá las piezas, el precio y
          el consumo estimado.
        </p>
        {accion}
      </div>
    </section>
  )
}
