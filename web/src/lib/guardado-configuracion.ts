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

/** Registra un fallo solo si la petición corresponde al borrador actual. */
export function aplicarErrorSiRevisionActual(
  revisionPeticion: number,
  revisionActual: number,
  aplicar: () => void,
): boolean {
  if (revisionPeticion !== revisionActual) return false
  aplicar()
  return true
}

/** Controla petición de preview con debounce y descarta respuestas de revisiones previas. */
export function previsualizarSiVigente<T>(
  revision: number,
  actual: () => number,
  pedir: () => Promise<T>,
  aplicar: (resultado: T) => void,
  fallar: () => void,
): () => void {
  let cancelado = false
  const temporizador = setTimeout(() => {
    if (cancelado || revision !== actual()) return
    void pedir().then(
      (resultado) => {
        if (!cancelado && revision === actual()) aplicar(resultado)
      },
      () => {
        if (!cancelado && revision === actual()) fallar()
      },
    )
  }, 180)

  return () => {
    cancelado = true
    clearTimeout(temporizador)
  }
}

/** Revisión del borrador y contador de revalidaciones tras guardar. */
export interface RevisionesAlGuardar {
  revision: number
  revalidaciones: number
}

/**
 * Guardar invalida las respuestas en vuelo, pero no cambia las piezas: la
 * compatibilidad debe volver a consultarse en vez de quedarse sin informe.
 */
export function revisionesAlGuardar(actual: RevisionesAlGuardar): RevisionesAlGuardar {
  return {
    revision: actual.revision + 1,
    revalidaciones: actual.revalidaciones + 1,
  }
}
