import { vi } from 'vitest'

/**
 * Mock compartido de `lightweight-charts` (jsdom no lo ejecuta): forma
 * **superset** de lo que todos los paneles/ utils necesitan, con los manejos
 * exportados para que cada test afirme sobre los mismos `vi.fn`.
 *
 * Cada fichero de test aísla los módulos, así que aquí hay una instancia por
 * fichero; los `beforeEach` de cada test la limpian como ya hacían.
 */

export const makePriceLine = () => ({
  applyOptions: vi.fn<(options: unknown) => void>(),
  options: vi.fn(() => ({})),
  removePriceLine: vi.fn(),
})
export type PriceLineMock = ReturnType<typeof makePriceLine>

export const makeSeries = () => ({
  setData: vi.fn<(data: unknown[]) => void>(),
  applyOptions: vi.fn<(options: unknown) => void>(),
  createPriceLine: vi.fn<(options: unknown) => PriceLineMock>(() => {
    const line = makePriceLine()
    seriesMock.priceLines.push(line)
    return line
  }),
  removePriceLine: vi.fn<(line: unknown) => void>(),
  priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
  attachPrimitive: vi.fn<(primitive: unknown) => void>(),
  detachPrimitive: vi.fn<(primitive: unknown) => void>(),
  priceToCoordinate: vi.fn<(price: number) => number | null>(() => null),
  coordinateToPrice: vi.fn<(coordinate: number) => number | null>(() => null),
})
export type SeriesMock = ReturnType<typeof makeSeries>

/** Series creadas por `chart.addSeries`, en orden. */
export const seriesMock = {
  make: makeSeries,
  created: [] as SeriesMock[],
  /** Líneas de precio creadas vía `series.createPriceLine`. */
  priceLines: [] as PriceLineMock[],
}

export const timeScaleMock = {
  fitContent: vi.fn(),
  setVisibleRange: vi.fn<(range: { from: number; to: number }) => void>(),
  subscribeVisibleTimeRangeChange: vi.fn<(handler: unknown) => void>(),
  timeToCoordinate: vi.fn<(time: number) => number | null>(() => null),
  coordinateToTime: vi.fn<(x: number) => number | null>(() => null),
}

export const chartMock = {
  addSeries: vi.fn<(definition: unknown, options?: unknown, paneIndex?: number) => SeriesMock>(
    () => {
      const series = makeSeries()
      seriesMock.created.push(series)
      return series
    },
  ),
  removeSeries: vi.fn<(series: unknown) => void>(),
  remove: vi.fn(),
  timeScale: vi.fn(() => timeScaleMock),
  timeScaleMock,
  subscribeCrosshairMove: vi.fn<(handler: unknown) => void>(),
  unsubscribeCrosshairMove: vi.fn(),
  subscribeClick: vi.fn<(handler: unknown) => void>(),
  unsubscribeClick: vi.fn(),
  addPane: vi.fn(),
  removePane: vi.fn(),
  panes: vi.fn(() => []),
}

export const createChart = vi.fn(() => chartMock)

export const AreaSeries = 'AreaSeries'
export const CandlestickSeries = 'CandlestickSeries'
export const HistogramSeries = 'HistogramSeries'
export const LineSeries = 'LineSeries'
export const ColorType = { Solid: 'solid', VerticalGradient: 'gradient' }
export const CrosshairMode = { Normal: 0, Magnet: 1 }
export const LineStyle = { Solid: 0, Dotted: 1, Dashed: 2 }
export const PriceLineSource = { LastBar: 0, LastValue: 1 }
