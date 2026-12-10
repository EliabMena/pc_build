/**
 * Fondo del visor 3D según el tema claro/oscuro (spec 4.2 y DESIGN.md).
 *
 * La escena no fija un color oscuro: lee la variable CSS del tema aplicado al
 * documento, de modo que el lienzo siga el mismo fondo que su contenedor. Si la
 * variable no está disponible, usa el color de respaldo del tema detectado. Sin
 * dependencias de `three` ni del DOM: se prueba sola.
 */
import type { ResolvedTheme } from '../lib/theme'

/** Color de respaldo del lienzo por tema, equivalente a `--surface-container-low`. */
export const FONDO_VISOR: Record<ResolvedTheme, number> = {
  light: 0xf7f7f8,
  dark: 0x141417,
}

/** Tema efectivo a partir de la lista de clases de `<html>`. */
export function temaDesdeClases(clases: string): ResolvedTheme {
  return clases.split(/\s+/).includes('dark') ? 'dark' : 'light'
}

/** Canal RGB acotado al rango válido. */
function canal(valor: number): number {
  return Math.min(Math.max(Math.round(valor), 0), 255)
}

/**
 * Convierte un color CSS (`#rgb`, `#rrggbb`, `rgb(...)` o `rgba(...)`) al entero
 * que espera `THREE.Color`. Devuelve `null` si el valor no es un color sólido.
 */
export function colorDesdeCss(valor: string | null | undefined): number | null {
  if (typeof valor !== 'string') {
    return null
  }
  const texto = valor.trim().toLowerCase()
  if (texto === '') {
    return null
  }

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(texto)
  if (hex !== null) {
    const cifras = hex[1]!
    const completo =
      cifras.length === 3
        ? cifras
            .split('')
            .map((cifra) => cifra + cifra)
            .join('')
        : cifras
    return Number.parseInt(completo, 16)
  }

  const rgb =
    /^rgba?\(\s*([\d.]+)(?:\s*,\s*|\s+)([\d.]+)(?:\s*,\s*|\s+)([\d.]+)(?:\s*(?:,|\/)\s*[\d.]+%?)?\s*\)$/.exec(
      texto,
    )
  if (rgb === null) {
    return null
  }
  const rojo = Number(rgb[1])
  const verde = Number(rgb[2])
  const azul = Number(rgb[3])
  if (![rojo, verde, azul].every(Number.isFinite)) {
    return null
  }
  return (canal(rojo) << 16) | (canal(verde) << 8) | canal(azul)
}

/** Color del lienzo: la variable CSS del tema manda; si falta, el respaldo del tema. */
export function colorFondoVisor(
  valorCss: string | null | undefined,
  tema: ResolvedTheme,
): number {
  return colorDesdeCss(valorCss) ?? FONDO_VISOR[tema]
}
