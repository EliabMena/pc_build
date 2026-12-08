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
