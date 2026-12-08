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

/**
 * Versiones que descartan respuestas asíncronas viejas.
 *
 * `guardado` identifica el borrador ante los guardados y la compatibilidad;
 * avanza al editar y al guardar. `vistaPrevia` solo avanza cuando cambian las
 * piezas: guardar no las cambia, así una vista previa en vuelo sigue vigente y
 * sus módulos de RAM no se pierden.
 */
export interface RevisionesBorrador {
  guardado: number
  vistaPrevia: number
}

/** Editar piezas invalida toda respuesta en vuelo del borrador anterior. */
export function revisionesTrasEdicion(actual: RevisionesBorrador): RevisionesBorrador {
  return {
    guardado: actual.guardado + 1,
    vistaPrevia: actual.vistaPrevia + 1,
  }
}

/** Guardar invalida los guardados en vuelo, pero no la vista previa vigente. */
export function revisionesTrasGuardar(actual: RevisionesBorrador): RevisionesBorrador {
  return {
    guardado: actual.guardado + 1,
    vistaPrevia: actual.vistaPrevia,
  }
}
