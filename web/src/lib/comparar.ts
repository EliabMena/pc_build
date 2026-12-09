/**
 * Enlaces de configuraciones guardadas para la comparación (spec 3.6).
 *
 * La interfaz acepta el enlace completo que se comparte o el identificador
 * público suelto; no interpreta ni valida la configuración, solo extrae los
 * identificadores para la URL.
 */

const MAXIMO = 3
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ENLACE_CONFIGURACION = /\/configuracion\/([^/?#\s]+)/i

function identificador(trozo: string): string | undefined {
  const enlace = ENLACE_CONFIGURACION.exec(trozo)
  const candidato = (enlace?.[1] ?? trozo).trim()
  return UUID.test(candidato) ? candidato.toLowerCase() : undefined
}

/** Identificadores públicos de una lista de enlaces o de textos sueltos. */
export function idsDesdeEnlaces(texto: string): string[] {
  const ids = texto
    .split(/[\s,]+/)
    .map(identificador)
    .filter((id): id is string => id !== undefined)
  return Array.from(new Set(ids)).slice(0, MAXIMO)
}
