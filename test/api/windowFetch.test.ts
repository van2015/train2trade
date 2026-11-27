import { describe, expect, it } from 'vitest'
import { MAX_CANDLES } from '@/api/candleRequest'
import { MAX_WINDOW_CANDLES, MAX_WINDOW_REQUESTS, planWindowRequests } from '@/api/windowFetch'
import { Timeframe } from '@/domain/candles/timeframe'
import { candle } from '../support/candles'

const T0 = 1_700_000_000_000
const HOUR = Timeframe.HOUR.ms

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

    const plan = planWindowRequests({ from: T0, to: T0 + 4 * HOUR }, available, Timeframe.HOUR)

    expect(plan).toEqual([])
  })

  it('devuelve [] cuando no hay rango decidido', () => {
    expect(planWindowRequests({}, [at(0)], Timeframe.HOUR)).toEqual([])
  })

  it('devuelve solo el hueco que falta, sin tocar lo disponible', () => {
    const available = [0, 1, 2, 3, 4, 7, 8, 9].map(at)

    const plan = planWindowRequests({ from: T0, to: T0 + 9 * HOUR }, available, Timeframe.HOUR)

    expect(plan).toEqual([{ from: T0 + 5 * HOUR, to: T0 + 6 * HOUR }])
  })

  it('planifica los huecos de los extremos por delante y por detrás', () => {
    const available = [4, 5, 6].map(at)

    const plan = planWindowRequests({ from: T0, to: T0 + 9 * HOUR }, available, Timeframe.HOUR)

    expect(plan).toEqual([
      { from: T0, to: T0 + 3 * HOUR },
      { from: T0 + 7 * HOUR, to: T0 + 9 * HOUR },
    ])
  })

  it('sin velas disponibles pide el rango entero', () => {
    const plan = planWindowRequests({ from: T0, to: T0 + 9 * HOUR }, [], Timeframe.HOUR)

    expect(plan).toEqual([{ from: T0, to: T0 + 9 * HOUR }])
  })

  it('un hueco de una sola vela produce un rango admisible (from < to)', () => {
    const available = [0, 2].map(at)

    const plan = planWindowRequests({ from: T0, to: T0 + 2 * HOUR }, available, Timeframe.HOUR)

    // candleLimitForRange exige from < to: la vela única viaja con un ms de margen.
    expect(plan).toEqual([{ from: T0 + HOUR, to: T0 + HOUR + 1 }])
  })

  it('recorta el rango al techo y lo trocea en peticiones de ≤ MAX_CANDLES', () => {
    const lastWanted = T0 + 11_999 * HOUR // 12000 velas: más que el techo

    const plan = planWindowRequests({ from: T0, to: lastWanted }, [], Timeframe.HOUR)

    expect(plan).toHaveLength(MAX_WINDOW_CANDLES / MAX_CANDLES)
    expect(plan.every((range) => count(range) <= MAX_CANDLES)).toBe(true)
    expect(plan.at(-1)).toEqual({
      from: T0 + (MAX_WINDOW_CANDLES - MAX_CANDLES) * HOUR,
      to: T0 + (MAX_WINDOW_CANDLES - 1) * HOUR,
    })
  })

  it('con un hueco enorme solo cubre el techo desde el inicio del rango', () => {
    const available = [at(20_000)] // 20000 velas de hueco delante de la última

    const plan = planWindowRequests({ from: T0, to: T0 + 20_000 * HOUR }, available, Timeframe.HOUR)

    expect(plan.at(-1)?.to).toBe(T0 + (MAX_WINDOW_CANDLES - 1) * HOUR)
  })

  it('un rango abierto por el final se ancla al techo desde su inicio', () => {
    const plan = planWindowRequests({ from: T0 }, [], Timeframe.HOUR)

    expect(plan).toHaveLength(MAX_WINDOW_CANDLES / MAX_CANDLES)
    expect(plan.at(-1)?.to).toBe(T0 + (MAX_WINDOW_CANDLES - 1) * HOUR)
  })

  it('rango invertido → RangeError', () => {
    expect(() => planWindowRequests({ from: T0 + HOUR, to: T0 }, [], Timeframe.HOUR)).toThrow(
      RangeError,
    )
  })

  it('limita el número de peticiones por pasada aunque los huecos sean pequeños', () => {
    // 50 velas de 1h → 49 huecos de 58 velas (2842 en total): el techo de velas
    // no limita aquí el número de peticiones, solo lo hace el techo de peticiones.
    const available = Array.from({ length: 50 }, (_, index) => at(index))

    const plan = planWindowRequests({ from: T0, to: T0 + 49 * HOUR }, available, Timeframe.MINUTE)

    expect(plan.length).toBe(MAX_WINDOW_REQUESTS)
  })
})
