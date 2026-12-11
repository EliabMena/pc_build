import { describe, expect, test } from 'bun:test'
import {
  agregarJuego,
  CALIDADES,
  etiquetaClasificacion,
  etiquetaConfianza,
  etiquetaCuello,
  formatearFps,
  lineasSimulacion,
  normalizarJuegos,
  pasoClasificacion,
  pasoPanelFps,
  quitarJuego,
  RESOLUCIONES,
  textoPiezasFaltantes,
  textoRangoFps,
} from './fps'
import type { PiezaElegida } from './mi-configuracion'

describe('juegos del panel', () => {
  test('separa por comas y saltos de línea, recorta y quita repetidos sin distinguir mayúsculas', () => {
    expect(normalizarJuegos('Halo, half life\nhalo ,  ')).toEqual(['Halo', 'half life'])
  })

  test('agregar un juego repetido no lo duplica y conserva el primero', () => {
    expect(agregarJuego(['Halo'], ' halo ')).toEqual(['Halo'])
    expect(agregarJuego(['Halo'], 'Doom')).toEqual(['Halo', 'Doom'])
    expect(agregarJuego(['Halo'], '   ')).toEqual(['Halo'])
  })

  test('quitar un juego distingue mayúsculas igual que al agregarlo', () => {
    expect(quitarJuego(['Halo', 'Doom'], 'halo')).toEqual(['Doom'])
  })
})

describe('presentación de FPS', () => {
  test('el rango se muestra como rango, nunca solo el valor central', () => {
    const texto = textoRangoFps({ min: 61.4, point: 72.6, max: 84.6 })

    expect(texto).toBe('61–85 FPS')
    expect(texto).not.toBe(formatearFps(72.6))
  })

  test('confianza, clasificación y cuello de botella salen de la API', () => {
    expect(etiquetaConfianza('alta')).toBe('Confianza alta')
    expect(etiquetaConfianza('baja')).toBe('Confianza baja')
    expect(etiquetaClasificacion('fluido')).toBe('Fluido')
    expect(etiquetaClasificacion('alta_tasa_refresco')).toBe('Alta tasa de refresco')
    expect(etiquetaCuello('cpu')).toBe('Limitado por CPU')
    expect(etiquetaCuello('gpu')).toBe('Limitado por GPU')
    expect(etiquetaCuello('balanced')).toBe('Equilibrado')
  })

  test('la barra de clasificación avanza en el orden de la API', () => {
    expect(pasoClasificacion('injugable')).toBe(0)
    expect(pasoClasificacion('jugable')).toBe(1)
    expect(pasoClasificacion('fluido')).toBe(2)
    expect(pasoClasificacion('alta_tasa_refresco')).toBe(3)
  })

  test('las opciones del selector son las que acepta la API', () => {
    expect(RESOLUCIONES.map((opcion) => opcion.valor)).toEqual(['1080p', '1440p', '4K'])
    expect(CALIDADES.map((opcion) => opcion.valor)).toEqual(['low', 'medium', 'high', 'ultra'])
  })
})

describe('siguiente paso del panel', () => {
  test('con CPU o GPU faltante prioriza completar piezas aunque ya haya juegos', () => {
    expect(pasoPanelFps(['cpu'], [])).toBe('completar-piezas')
    expect(pasoPanelFps(['gpu'], ['Halo'])).toBe('completar-piezas')
  })

  test('con piezas completas y sin juegos pide elegir un juego', () => {
    expect(pasoPanelFps([], [])).toBe('agregar-juego')
  })

  test('con piezas y juegos deja ver los resultados', () => {
    expect(pasoPanelFps([], ['Halo'])).toBe('ver-resultados')
  })
})

describe('piezas faltantes del panel', () => {
  test('nombra en español las piezas que la API informa como faltantes', () => {
    expect(textoPiezasFaltantes(['cpu'])).toBe('Procesador')
    expect(textoPiezasFaltantes(['gpu'])).toBe('Tarjeta gráfica')
  })

  test('une dos piezas con "y" y respeta el orden recibido', () => {
    expect(textoPiezasFaltantes(['cpu', 'gpu'])).toBe('Procesador y Tarjeta gráfica')
    expect(textoPiezasFaltantes(['gpu', 'cpu'])).toBe('Tarjeta gráfica y Procesador')
  })

  test('sin faltantes no inventa texto', () => {
    expect(textoPiezasFaltantes([])).toBe('')
  })
})

describe('piezas para simular', () => {
  test('solo envía identificador, categoría y cantidad', () => {
    const piezas: PiezaElegida[] = [
      { id: 3, category: 'cpu', brand: 'Marca', name: 'CPU sintética', reference_price: 100, quantity: 1 },
      { id: 9, category: 'storage', brand: 'Marca', name: 'SSD sintético', reference_price: 50, quantity: 2 },
    ]

    expect(lineasSimulacion(piezas)).toEqual([
      { component_id: 3, category: 'cpu', quantity: 1 },
      { component_id: 9, category: 'storage', quantity: 2 },
    ])
  })
})
