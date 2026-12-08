/** Formato de cifras para la interfaz (spec 3.1). */

const FORMATO_PRECIO = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
})

const FORMATO_ENTERO = new Intl.NumberFormat('es', { maximumFractionDigits: 0 })

/**
 * Precio de referencia en USD.
 *
 * Un precio faltante se muestra como "Sin precio", nunca como `$0`
 * (`DESIGN.md`, regla 8).
 */
export function formatearPrecio(valor: number | null | undefined): string {
  return typeof valor === 'number' && Number.isFinite(valor)
    ? FORMATO_PRECIO.format(valor)
    : 'Sin precio'
}

/** Número entero con separadores en español. */
export function formatearEntero(valor: number): string {
  return FORMATO_ENTERO.format(valor)
}

/** Consumo estimado en vatios; sin dato se dice explícitamente. */
export function formatearConsumo(vatios: number | null | undefined): string {
  return typeof vatios === 'number' && Number.isFinite(vatios)
    ? `${FORMATO_ENTERO.format(vatios)} W`
    : 'Sin dato'
}
