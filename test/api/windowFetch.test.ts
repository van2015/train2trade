import { describe, expect, it } from 'vitest'
import {
  MAX_WINDOW_CANDLES,
  MAX_WINDOW_REQUESTS,
  clampRangeWidth,
  clampToRecentWindow,
  planWindowRequests,
} from '@/api/windowFetch'
import { Timeframe } from '@/domain/candles/timeframe'
import { candle } from '../support/candles'

const T0 = 1_700_002_800_000 // hora epoch alineada (472223 × 3 600 000), como las de Binance
const HOUR = Timeframe.HOUR.ms
const PAGE_SIZE = 1000 // tope de página que declara el proveedor falso de los tests

/** Vela horaria en el índice `index` de la serie base. */
function at(index: number) {
  return candle(T0 + index * HOUR, 100)
}

/** Número de velas que cubre un rango horario alineado. */
function count(range: { from?: number; to?: number }) {
  return Math.floor(((range.to ?? 0) - (range.from ?? 0)) / HOUR) + 1
}

describe('planWindowRequests', () => {
  it('devuelve [] cuando el rango ya está cubierto', () => {
    const available = [0, 1, 2, 3, 4].map(at)

    const plan = planWindowRequests(
      { from: T0, to: T0 + 4 * HOUR },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
    )

    expect(plan).toEqual([])
  })

  it('force planifica el rango entero aunque esté cubierto', () => {
    const available = [0, 1, 2, 3, 4].map(at)

    const plan = planWindowRequests(
      { from: T0, to: T0 + 4 * HOUR },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
      { force: true },
    )

    expect(plan).toEqual([{ from: T0, to: T0 + 4 * HOUR }])
  })

  it('force alinea a la rejilla de la serie, no a la de la época', () => {
    // Vela desplazada 30 min de la época: con offset 0 no habría ningún punto
    // de rejilla dentro del rango y no se planificaría nada.
    const shifted = T0 + 30 * 60_000
    const available = [candle(shifted, 100)]

    const plan = planWindowRequests(
      { from: shifted, to: shifted },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
      { force: true },
    )

    expect(plan).toEqual([{ from: shifted, to: shifted + 1 }])
  })

  it('devuelve [] cuando no hay rango decidido', () => {
    expect(planWindowRequests({}, [at(0)], Timeframe.HOUR, PAGE_SIZE)).toEqual([])
  })

  it('devuelve solo el hueco que falta, sin tocar lo disponible', () => {
    const available = [0, 1, 2, 3, 4, 7, 8, 9].map(at)

    const plan = planWindowRequests(
      { from: T0, to: T0 + 9 * HOUR },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
    )

    expect(plan).toEqual([{ from: T0 + 5 * HOUR, to: T0 + 6 * HOUR }])
  })

  it('planifica los huecos de los extremos por delante y por detrás', () => {
    const available = [4, 5, 6].map(at)

    const plan = planWindowRequests(
      { from: T0, to: T0 + 9 * HOUR },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
    )

    expect(plan).toEqual([
      { from: T0, to: T0 + 3 * HOUR },
      // El hueco derecho arranca en la vela límite (6): pudo descargarse
      // incompleta y se re-pide para refrescarla.
      { from: T0 + 6 * HOUR, to: T0 + 9 * HOUR },
    ])
  })

  it('sin velas disponibles pide el rango entero', () => {
    const plan = planWindowRequests({ from: T0, to: T0 + 9 * HOUR }, [], Timeframe.HOUR, PAGE_SIZE)

    expect(plan).toEqual([{ from: T0, to: T0 + 9 * HOUR }])
  })

  it('un hueco de una sola vela produce un rango admisible (from < to)', () => {
    const available = [0, 2].map(at)

    const plan = planWindowRequests(
      { from: T0, to: T0 + 2 * HOUR },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
    )

    // candleLimitForRange exige from < to: la vela única viaja con un ms de margen.
    expect(plan).toEqual([{ from: T0 + HOUR, to: T0 + HOUR + 1 }])
  })

  // Contrato del plan `window-pagination-plan.md` (D2/D3): un rango CERRADO se
  // planifica ENTERO — antes se recortaba al techo de 5000 (cambio deliberado).
  it('planifica el rango cerrado entero, troceado en páginas de ≤ pageSize', () => {
    const lastWanted = T0 + 11_999 * HOUR // 12000 velas: más que el ancho de ventana

    const plan = planWindowRequests({ from: T0, to: lastWanted }, [], Timeframe.HOUR, PAGE_SIZE)

    expect(plan).toHaveLength(12) // 12000 velas → 12 páginas, ninguna abandonada
    expect(plan.every((range) => count(range) <= PAGE_SIZE)).toBe(true)
    expect(plan.at(-1)).toEqual({ from: T0 + 11_000 * HOUR, to: lastWanted })
  })

  it('trocea al tamaño de página que declara el proveedor', () => {
    const plan = planWindowRequests({ from: T0, to: T0 + 699 * HOUR }, [], Timeframe.HOUR, 300)

    expect(plan).toHaveLength(3) // 700 velas → 300 + 300 + 100
    expect(plan.every((range) => count(range) <= 300)).toBe(true)
  })

  it('un hueco enorme se cubre entero, sin recortarse al ancho de ventana', () => {
    const available = [at(20_000)] // 20000 velas de hueco delante de la última

    const plan = planWindowRequests(
      { from: T0, to: T0 + 20_000 * HOUR },
      available,
      Timeframe.HOUR,
      PAGE_SIZE,
    )

    // El hueco llega hasta la vela disponible − 1 paso (esa ya existe): 20000
    // velas de hueco → 20 páginas enteras, sin recorte al ancho de ventana.
    expect(plan).toHaveLength(20)
    expect(plan.at(-1)?.to).toBe(T0 + 19_999 * HOUR)
    expect(plan.every((range) => count(range) <= PAGE_SIZE)).toBe(true)
  })

  it('un rango abierto por el final se ancla al techo desde su inicio', () => {
    const plan = planWindowRequests({ from: T0 }, [], Timeframe.HOUR, PAGE_SIZE)

    expect(plan).toHaveLength(MAX_WINDOW_CANDLES / PAGE_SIZE)
    expect(plan.at(-1)?.to).toBe(T0 + (MAX_WINDOW_CANDLES - 1) * HOUR)
  })

  // Costuras (window-pagination-plan.md, arreglo posterior a pruebas manuales):
  // un tramo desalineado perdía la vela que caía en cada borde de página.
  it('alinea las páginas a la rejilla de la época: un rango desalineado no deja costuras', () => {
    const from = T0 + 1_234_567 // desalineado respecto de la hora
    const to = from + 2_500 * HOUR

    const plan = planWindowRequests({ from, to }, [], Timeframe.HOUR, PAGE_SIZE)

    expect(plan).toHaveLength(3) // 2500 velas de rejilla → 3 páginas
    expect(plan[0]?.from).toBe(T0 + HOUR) // primera vela de rejilla ≥ from
    expect(plan.at(-1)?.to).toBe(T0 + 2_500 * HOUR) // última ≤ to
    for (let index = 1; index < plan.length; index += 1) {
      // Sin costuras: cada página empieza en la vela siguiente a la anterior.
      expect(plan[index]?.from).toBe((plan[index - 1]?.to ?? 0) + HOUR)
    }
    for (const page of plan) {
      expect((page.from ?? 1) % HOUR).toBe(0) // bordes siempre en la rejilla
      expect((page.to ?? 1) % HOUR).toBe(0)
    }
  })

  it('alinea a la rejilla de los datos, no a la de la época', () => {
    const grid = 800_000 // serie con rejilla desplazada (p. ej. un CSV)
    const at = (index: number) => candle(T0 + grid + index * HOUR, 100)
    const available = [0, 1, 2].map(at)
    const from = T0 + grid - 4_000_000 // hueco izquierdo desalineado
    const to = T0 + grid + 3 * HOUR + 1_500_000 // hueco derecho desalineado

    const plan = planWindowRequests({ from, to }, available, Timeframe.HOUR, PAGE_SIZE)

    // La única vela de rejilla de cada hueco, en su sitio exacto; el derecho
    // incluye además la vela límite (pudo descargarse incompleta).
    expect(plan).toEqual([
      { from: T0 + grid - HOUR, to: T0 + grid - HOUR + 1 },
      { from: T0 + grid + 2 * HOUR, to: T0 + grid + 3 * HOUR },
    ])
  })

  it('rango invertido → RangeError', () => {
    expect(() =>
      planWindowRequests({ from: T0 + HOUR, to: T0 }, [], Timeframe.HOUR, PAGE_SIZE),
    ).toThrow(RangeError)
  })

  // D9 (window-pagination-plan.md): más huecos que MAX_WINDOW_REQUESTS → se
  // FUSIONA el tramo entero (el merge del repo absorbe el solape) en vez del
  // `break` que abandonaba el resto del rango (cambio deliberado).
  it('más huecos que MAX_WINDOW_REQUESTS fusiona el tramo y lo cubre entero', () => {
    // 50 velas de 1h → 49 huecos de 58 minutos cada uno.
    const available = Array.from({ length: 50 }, (_, index) => at(index))
    const minute = (range: { from?: number; to?: number }) =>
      Math.floor(((range.to ?? 0) - (range.from ?? 0)) / Timeframe.MINUTE.ms) + 1

    const plan = planWindowRequests(
      { from: T0, to: T0 + 49 * HOUR },
      available,
      Timeframe.MINUTE,
      PAGE_SIZE,
    )

    expect(plan.length).toBeLessThan(MAX_WINDOW_REQUESTS) // fusionado, no cortado
    // Cubre los dos extremos: el plan antiguo (`break`) abandona el hueco 21+.
    expect(plan[0]?.from).toBe(T0 + Timeframe.MINUTE.ms) // tras la 1ª vela disponible
    expect(plan.at(-1)?.to).toBe(T0 + 49 * HOUR - Timeframe.MINUTE.ms) // hasta el último hueco
    expect(plan.every((range) => minute(range) <= PAGE_SIZE)).toBe(true)
  })
})

describe('clampRangeWidth', () => {
  it('un rango dentro del ancho máximo queda intacto', () => {
    const range = { from: T0, to: T0 + (MAX_WINDOW_CANDLES - 1) * HOUR } // exactamente el ancho

    expect(clampRangeWidth(range, Timeframe.HOUR)).toEqual(range)
  })

  it('un rango más ancho recorta el inicio preservando el final (D7)', () => {
    const to = T0 + MAX_WINDOW_CANDLES * HOUR // 5001 velas

    const clamped = clampRangeWidth({ from: T0, to }, Timeframe.HOUR)

    expect(clamped).toEqual({ from: T0 + HOUR, to })
  })

  it('respeta un ancho máximo propio', () => {
    const clamped = clampRangeWidth({ from: T0, to: T0 + 99 * HOUR }, Timeframe.HOUR, 10)

    expect(clamped).toEqual({ from: T0 + 90 * HOUR, to: T0 + 99 * HOUR }) // 10 velas exactas
  })

  it('un rango con un límite sin decidir no se toca', () => {
    expect(clampRangeWidth({ to: T0 }, Timeframe.HOUR)).toEqual({ to: T0 })
    expect(clampRangeWidth({ from: T0 }, Timeframe.HOUR)).toEqual({ from: T0 })
    expect(clampRangeWidth({}, Timeframe.HOUR)).toEqual({})
  })
})

describe('clampToRecentWindow', () => {
  const NOW = 1_800_000_000_000
  const MINUTE = Timeframe.MINUTE.ms
  const DAY = 86_400_000

  it('un rango que llega al presente se acota a las últimas pageSize velas (D1)', () => {
    const clamped = clampToRecentWindow(
      { from: NOW - 10 * DAY, to: NOW },
      Timeframe.MINUTE,
      1000,
      NOW,
    )

    // La ventana desde la fecha actual:999 velas anteriores + la de ahora.
    expect(clamped).toEqual({ from: NOW - 999 * MINUTE, to: NOW })
  })

  it('con un to dentro de la última página recorta solo el inicio', () => {
    const range = { from: NOW - 5 * DAY, to: NOW - 100 * MINUTE }

    expect(clampToRecentWindow(range, Timeframe.MINUTE, 1000, NOW)).toEqual({
      from: NOW - 999 * MINUTE,
      to: NOW - 100 * MINUTE,
    })
  })

  it('un rango histórico (fuera de la última página) queda intacto (D3)', () => {
    const viejo2023 = { from: T0, to: T0 + 99 * HOUR }
    expect(clampToRecentWindow(viejo2023, Timeframe.HOUR, 1000, NOW)).toEqual(viejo2023)

    // Termina hace más de una página: se pide entero (es lo que ve el usuario).
    const aislado = { from: NOW - 30 * DAY, to: NOW - 1000 * MINUTE }
    expect(clampToRecentWindow(aislado, Timeframe.MINUTE, 1000, NOW)).toEqual(aislado)
  })

  it('el umbral es exactamente la primera vela de la página', () => {
    // `to` justo en el inicio de la ventana ⇒ llega al presente: se acota.
    const enUmbral = { from: NOW - 3 * DAY, to: NOW - 999 * MINUTE }
    expect(clampToRecentWindow(enUmbral, Timeframe.MINUTE, 1000, NOW)).toEqual({
      from: NOW - 999 * MINUTE,
      to: NOW - 999 * MINUTE,
    })

    // Un minuto más antiguo ⇒ no llega: intacto.
    const antes = { from: NOW - 3 * DAY, to: NOW - 1000 * MINUTE }
    expect(clampToRecentWindow(antes, Timeframe.MINUTE, 1000, NOW)).toEqual(antes)
  })

  it('un rango con un límite sin decidir no se toca', () => {
    expect(clampToRecentWindow({ from: T0 }, Timeframe.HOUR, 1000, NOW)).toEqual({ from: T0 })
    expect(clampToRecentWindow({}, Timeframe.HOUR, 1000, NOW)).toEqual({})
  })
})
