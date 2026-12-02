import { describe, expect, it } from 'vitest'
import { candleLimitForRange } from '@/api/candleRequest'
import { Timeframe } from '@/domain/candles/timeframe'

const PAGE_SIZE = 1000

describe('candleLimitForRange', () => {
  it('calcula cuántas velas hay en el rango (extremos inclusivos)', () => {
    // 00:00 → 04:00 en 1h = 5 velas (00,01,02,03,04)
    expect(candleLimitForRange(0, 4 * Timeframe.HOUR.ms, Timeframe.HOUR, PAGE_SIZE)).toBe(5)
  })

  it('limita el resultado al tamaño de página del proveedor', () => {
    const tenYears = 10 * 365 * 24 * Timeframe.HOUR.ms
    expect(candleLimitForRange(0, tenYears, Timeframe.HOUR, PAGE_SIZE)).toBe(PAGE_SIZE)
    expect(candleLimitForRange(0, tenYears, Timeframe.HOUR, 300)).toBe(300)
  })

  it('rechaza fechas invertidas (start >= end)', () => {
    expect(() => candleLimitForRange(1000, 1000, Timeframe.HOUR, PAGE_SIZE)).toThrow()
    expect(() => candleLimitForRange(2000, 1000, Timeframe.HOUR, PAGE_SIZE)).toThrow()
  })
})
