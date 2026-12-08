/** Aplica una respuesta solo si el borrador no cambió desde el inicio de la petición. */
export function aplicarSiRevisionActual<T>(
  revisionPeticion: number,
  revisionActual: number,
  valor: T,
  aplicar: (valor: T) => void,
): boolean {
  if (revisionPeticion !== revisionActual) return false
  aplicar(valor)
  return true
}
