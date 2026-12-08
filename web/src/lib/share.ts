import { aplicarSiRevisionActual } from './guardado-configuracion'

/** Copia un enlace sin dejar escapar rechazos de permisos del navegador. */
export async function copiarEnlace(
  enlace: string,
  copiar: (texto: string) => Promise<void>,
): Promise<boolean> {
  try {
    await copiar(enlace)
    return true
  } catch {
    return false
  }
}

/** Evita mostrar resultado de clipboard si enlace o borrador cambió mientras esperaba. */
export async function copiarEnlaceSiVigente(
  enlace: string,
  copiar: (texto: string) => Promise<void>,
  revision: number,
  revisionActual: () => number,
  aplicar: (copiado: boolean) => void,
): Promise<void> {
  const copiado = await copiarEnlace(enlace, copiar)
  aplicarSiRevisionActual(revision, revisionActual(), copiado, aplicar)
}
