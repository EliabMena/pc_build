/**
 * Calidad adaptable del visor (spec 4.7).
 *
 * El navegador aporta lo que sabe del equipo (núcleos, memoria, pantalla
 * táctil y preferencia de movimiento) y este módulo decide un perfil. Los
 * equipos débiles y los móviles bajan la resolución de dibujo, apagan el mapa
 * de entorno y dejan los cables apagados por defecto, y limitan los cuadros;
 * el resto conserva la escena de 4.2. No usa `three` ni el DOM: se prueba sola.
 *
 * La escena base no dibuja mapas de sombra desde 4.2 (luces directas). El
 * perfil los mantiene apagados en todos los niveles para que un equipo débil
 * nunca pague ese costo; si una escena futura los activa, `sombras` ya forma
 * parte del contrato.
 */

/** Nivel de calidad elegido para el equipo. */
export type NivelCalidad = 'alta' | 'media' | 'baja'

/** Datos del equipo que el navegador expone; `null` si no los informa. */
export interface PerfilDispositivo {
  /** Pantalla táctil de teléfono o tableta. */
  movil: boolean
  /** `navigator.hardwareConcurrency`; `null` si no está disponible. */
  nucleos: number | null
  /** `navigator.deviceMemory` en GB; `null` si no está disponible. */
  memoriaGb: number | null
  /** El sistema pide menos movimiento. */
  movimientoReducido: boolean
  /** Densidad de píxeles del equipo. */
  pixelRatio: number
}

/** Ajustes que el visor aplica al renderizador y al montaje. */
export interface AjustesCalidad {
  nivel: NivelCalidad
  /** Tope de densidad de píxeles del lienzo. */
  pixelRatio: number
  /** Antialiasing del contexto WebGL. */
  antialias: boolean
  /** Mapas de sombra del renderizador. */
  sombras: boolean
  /** Mapa de entorno de estudio (reflejos metálicos). */
  entorno: boolean
  /** Cables de montaje construidos desde los conectores; encendidos al abrir. */
  cables: boolean
  /** Animaciones de entrada y salida activadas al abrir. */
  animaciones: boolean
  /** Tope de cuadros por segundo del ciclo. */
  limiteFps: number
}

/** Valores en crudo que expone el navegador. */
export interface EntornoNavegador {
  userAgent: string
  maxTouchPoints: number
  hardwareConcurrency: number | null
  deviceMemory: number | null
  movimientoReducido: boolean
  pixelRatio: number
}

const MOVIL = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i

/** iPadOS se presenta como Macintosh; la pantalla táctil lo delata. */
function esMovil(userAgent: string, maxTouchPoints: number): boolean {
  return MOVIL.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
}

/** Normaliza a un entero positivo o `null` (memoria y núcleos no fiables). */
function enteroPositivo(valor: number | null): number | null {
  return valor !== null && Number.isFinite(valor) && valor > 0 ? Math.floor(valor) : null
}

/** Extrae el perfil del equipo desde los valores del navegador. */
export function leerPerfil(entorno: EntornoNavegador): PerfilDispositivo {
  const pixelRatio =
    Number.isFinite(entorno.pixelRatio) && entorno.pixelRatio > 0 ? entorno.pixelRatio : 1
  return {
    movil: esMovil(entorno.userAgent, entorno.maxTouchPoints),
    nucleos: enteroPositivo(entorno.hardwareConcurrency),
    memoriaGb: enteroPositivo(entorno.deviceMemory),
    movimientoReducido: entorno.movimientoReducido,
    pixelRatio,
  }
}

/** Topes por nivel: resolución, antialiasing y cuadros. */
const TOPES: Record<
  NivelCalidad,
  Pick<AjustesCalidad, 'pixelRatio' | 'antialias' | 'entorno' | 'cables' | 'limiteFps'>
> = {
  alta: { pixelRatio: 2, antialias: true, entorno: true, cables: true, limiteFps: 60 },
  media: { pixelRatio: 1.5, antialias: true, entorno: true, cables: true, limiteFps: 60 },
  baja: { pixelRatio: 1, antialias: false, entorno: false, cables: false, limiteFps: 30 },
}

/**
 * Elige el perfil según el equipo.
 *
 * Móvil o hardware de gama baja (4 núcleos o 4 GB) va a `baja`. Sin datos de
 * hardware se queda en `media`: es la opción prudente para un portátil
 * promedio. `prefers-reduced-motion` apaga las animaciones sin bajar el nivel,
 * porque el equipo puede ser potente y el pedido es de accesibilidad.
 */
export function elegirCalidad(perfil: PerfilDispositivo): AjustesCalidad {
  const gamaBaja =
    perfil.movil ||
    (perfil.nucleos !== null && perfil.nucleos <= 4) ||
    (perfil.memoriaGb !== null && perfil.memoriaGb <= 4)
  const gamaMedia =
    (perfil.nucleos !== null && perfil.nucleos <= 8) ||
    (perfil.memoriaGb !== null && perfil.memoriaGb <= 8)
  const sinDatos = perfil.nucleos === null && perfil.memoriaGb === null
  const nivel: NivelCalidad = gamaBaja ? 'baja' : gamaMedia || sinDatos ? 'media' : 'alta'
  const topes = TOPES[nivel]
  return {
    nivel,
    pixelRatio: Math.max(1, Math.min(perfil.pixelRatio, topes.pixelRatio)),
    antialias: topes.antialias,
    sombras: false,
    entorno: topes.entorno,
    cables: topes.cables,
    animaciones: !perfil.movimientoReducido && nivel !== 'baja',
    limiteFps: topes.limiteFps,
  }
}
