import { afterEach, describe, expect, it } from 'vitest'
import { TickMarkType } from 'lightweight-charts'
import {
  formatAxisTick,
  formatChartTime,
  formatCrosshairTime,
  priceFormatFor,
} from '@/components/utils/chartFormat'
import { Timeframe } from '@/domain/candles/timeframe'
import { restoreTz, withTz } from '../../support/timezone'

describe('priceFormatFor', () => {
  it('usa dos decimales para precios grandes', () => {
    expect(priceFormatFor(75_894.45)).toEqual({ precision: 2, minMove: 0.01 })
    expect(priceFormatFor(1_000)).toEqual({ precision: 2, minMove: 0.01 })
  })

  it('aumenta la precisión a medida que el precio baja', () => {
    expect(priceFormatFor(250.5)).toEqual({ precision: 4, minMove: 0.0001 })
    expect(priceFormatFor(0.5)).toEqual({ precision: 6, minMove: 0.000001 })
    expect(priceFormatFor(0.0000123)).toEqual({ precision: 8, minMove: 0.00000001 })
  })

  it('usa el valor absoluto (también funciona con precios negativos)', () => {
    expect(priceFormatFor(-5_000)).toEqual({ precision: 2, minMove: 0.01 })
  })
})

/** 2023-11-14 22:13:20 UTC ⇒ Tokio (UTC+9) 2023-11-15 07:13:20, Nueva York 17:13:20. */
const T = 1_700_000_000_000

afterEach(restoreTz)

describe('formatChartTime', () => {
  it('usa el huso del navegador cuando no lleva timeframe', () => {
    expect(withTz('Asia/Tokyo', () => formatChartTime(T))).toBe('2023-11-15 07:13')
    expect(withTz('America/New_York', () => formatChartTime(T))).toBe('2023-11-14 17:13')
  })

  it('usa UTC con timeframe de 1d aunque el navegador esté en otro huso', () => {
    expect(withTz('Asia/Tokyo', () => formatChartTime(T, Timeframe.DAY))).toBe('2023-11-14 22:13')
    expect(withTz('America/New_York', () => formatChartTime(T, Timeframe.DAY))).toBe(
      '2023-11-14 22:13',
    )
  })

  it('en timeframes intradía usa el navegador', () => {
    expect(withTz('Asia/Tokyo', () => formatChartTime(T, Timeframe.HOUR))).toBe('2023-11-15 07:13')
  })

  it('rellena con ceros y conserva la forma YYYY-MM-DD HH:mm', () => {
    const instant = Date.UTC(2026, 0, 5, 6, 7)

    expect(withTz('UTC', () => formatChartTime(instant))).toBe('2026-01-05 06:07')
  })
})

describe('formatCrosshairTime', () => {
  it('en intradía muestra solo la hora local', () => {
    expect(withTz('Asia/Tokyo', () => formatCrosshairTime(T, Timeframe.HOUR))).toBe('07:13')
    expect(withTz('America/New_York', () => formatCrosshairTime(T))).toBe('17:13')
  })

  it('en 1d muestra la fecha en UTC (las velas diarias abren a 00:00 UTC)', () => {
    expect(withTz('Asia/Tokyo', () => formatCrosshairTime(T, Timeframe.DAY))).toBe('2023-11-14')
  })
})

describe('formatAxisTick', () => {
  it('los ticks de fecha van en UTC (día del exchange, sin días fantasma)', () => {
    expect(withTz('Asia/Tokyo', () => formatAxisTick(T, TickMarkType.Year, 'en-US'))).toBe('2023')
    expect(withTz('Asia/Tokyo', () => formatAxisTick(T, TickMarkType.Month, 'en-US'))).toBe('Nov')
    expect(
      withTz('America/New_York', () => formatAxisTick(T, TickMarkType.DayOfMonth, 'en-US')),
    ).toBe('14')
  })

  it('los ticks de hora van en el huso del navegador', () => {
    expect(withTz('Asia/Tokyo', () => formatAxisTick(T, TickMarkType.Time, 'en-US'))).toBe('07:13')
    expect(withTz('America/New_York', () => formatAxisTick(T, TickMarkType.Time, 'en-US'))).toBe(
      '17:13',
    )
    expect(
      withTz('Asia/Tokyo', () => formatAxisTick(T, TickMarkType.TimeWithSeconds, 'en-US')),
    ).toBe('07:13:20')
  })
})
