import { describe, expect, it, vi } from 'vitest'
import type { ISeriesApi } from 'lightweight-charts'
import { syncLastPriceLine } from '@/components/utils/lastPriceLine'
import { CHART_COLORS } from '@/components/utils/chartColors'
import { Candle } from '@/domain/candles/candle'

vi.mock('lightweight-charts', () => import('../../support/lightweightChartsMock'))

function candle(time: number, close = 100, open = 90): Candle {
  return Candle.from({ time, open, high: 110, low: 80, close, volume: 42 })
}

function fakeSeries() {
  const line = { applyOptions: vi.fn(), options: vi.fn(() => ({})) }
  const series = {
    createPriceLine: vi.fn((_options: unknown) => line),
    removePriceLine: vi.fn(),
  }
  return {
    line,
    series: series as unknown as ISeriesApi<'Candlestick'>,
    create: series.createPriceLine,
    remove: series.removePriceLine,
  }
}

describe('syncLastPriceLine', () => {
  it('crea la línea punteada en el cierre de la última vela, con etiqueta en el eje', () => {
    const { series, create } = fakeSeries()

    const result = syncLastPriceLine(series, null, [candle(1_000, 100), candle(2_000, 123.45)])

    expect(result).not.toBeNull()
    expect(create).toHaveBeenCalledWith({
      price: 123.45,
      color: CHART_COLORS.up, // última vela alcista (cierra por encima de la apertura)
      lineWidth: 1,
      lineStyle: 1, // LineStyle.Dotted
      axisLabelVisible: true,
      title: '',
    })
  })

  it('pinta la línea del color bajista cuando la última vela cierra a la baja', () => {
    const { series, create } = fakeSeries()

    syncLastPriceLine(series, null, [candle(2_000, 80)])

    expect(create.mock.calls[0]?.[0]).toMatchObject({ price: 80, color: CHART_COLORS.down })
  })

  it('actualiza la línea existente en su sitio, sin recrearla', () => {
    const { line, series, create } = fakeSeries()

    const first = syncLastPriceLine(series, null, [candle(1_000, 100)])
    const second = syncLastPriceLine(series, first, [candle(1_000, 100), candle(2_000, 95)])

    expect(second).toBe(first)
    expect(create).toHaveBeenCalledTimes(1)
    expect(line.applyOptions).toHaveBeenCalledWith(expect.objectContaining({ price: 95 }))
  })

  it('sin velas retira la línea y devuelve null', () => {
    const { line, series, remove } = fakeSeries()

    const first = syncLastPriceLine(series, null, [candle(1_000, 100)])
    const result = syncLastPriceLine(series, first, [])

    expect(result).toBeNull()
    expect(remove).toHaveBeenCalledWith(line)
  })

  it('sin velas ni línea no hace nada', () => {
    const { series, remove } = fakeSeries()

    expect(syncLastPriceLine(series, null, [])).toBeNull()
    expect(remove).not.toHaveBeenCalled()
  })
})
