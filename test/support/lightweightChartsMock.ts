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

export const makeSeries = () => {
  const series = {
    setData: vi.fn<(data: unknown[]) => void>(),
    applyOptions: vi.fn<(options: unknown) => void>(),
    createPriceLine: vi.fn<(options: unknown) => PriceLineMock>(() => {
      const line = makePriceLine()
      seriesMock.priceLines.push(line)
      return line
    }),
    removePriceLine: vi.fn<(line: unknown) => void>(),
    priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
    priceToCoordinate: vi.fn<(price: number) => number | null>(() => null),
    coordinateToPrice: vi.fn<(coordinate: number) => number | null>(() => null),
    attachPrimitive: vi.fn<(primitive: unknown) => void>(),
    detachPrimitive: vi.fn<(primitive: unknown) => void>(),
  }

  // Como en la librería: adjuntar entrega el contexto (chart/series/requestUpdate).
  series.attachPrimitive.mockImplementation((primitive) => {
    const target = primitive as { attached?: (param: unknown) => void }
    target.attached?.({ chart: chartMock, series, requestUpdate: vi.fn() })
  })
  series.detachPrimitive.mockImplementation((primitive) => {
    const target = primitive as { detached?: () => void }
    target.detached?.()
  })

  return series
}
export type SeriesMock = ReturnType<typeof makeSeries>

/** Series creadas por `chart.addSeries`, en orden. */
export const seriesMock = {
  make: makeSeries,
  created: [] as SeriesMock[],
  /** Líneas de precio creadas vía `series.createPriceLine`. */
  priceLines: [] as PriceLineMock[],
}

export const timeScaleMock = {
  fitContent: vi.fn(() => {
    // Emisión fiel: en la librería real `fitContent` recalcula el rango y dispara
    // `subscribeVisibleTimeRangeChange` síncronamente (recalculateAllPanes →
    // visibleStrictRange). Apagada por defecto; la enciende el test que lo necesite.
    if (!chartEvents.emitRangeOnFitContent || chartEvents.rangeHandler === null) return
    const first = chartEvents.candleTimes[0]
    const last = chartEvents.candleTimes[chartEvents.candleTimes.length - 1]
    if (first === undefined || last === undefined) return
    chartEvents.rangeHandler({ from: first, to: last })
  }),
  setVisibleRange: vi.fn<(range: { from: number; to: number }) => void>(),
  subscribeVisibleTimeRangeChange: vi.fn((handler: unknown) => {
    chartEvents.rangeHandler = handler as (visible: { from: number; to: number }) => void
  }),
  // Rango lógico (fraccional, sin recortar a los datos). `null` por defecto:
  // quien necesite el hueco lo rellena con mockReturnValueOnce.
  getVisibleLogicalRange: vi.fn<() => { from: number; to: number } | null>(() => null),
  timeToCoordinate: vi.fn<(time: number) => number | null>(() => null),
  coordinateToTime: vi.fn<(x: number) => number | null>(() => null),
}

/** Estado de la emisión del rango visible (ver `timeScaleMock.fitContent`). */
export const chartEvents = {
  emitRangeOnFitContent: false,
  rangeHandler: null as ((visible: { from: number; to: number }) => void) | null,
  /** Tiempos (s) de la última serie de velas: de ahí sale el rango emitido. */
  candleTimes: [] as number[],
}

/** Escala de precios derecha (`chart.priceScale('right')`): ancho y rango visible. */
export const priceScaleMock = {
  width: vi.fn(() => 70),
  getVisibleRange: vi.fn<() => { from: number; to: number } | null>(() => null),
  setVisibleRange: vi.fn<(range: { from: number; to: number }) => void>(),
  setAutoScale: vi.fn<(on: boolean) => void>(),
  applyOptions: vi.fn<(options: unknown) => void>(),
  options: vi.fn(() => ({})),
}

export const chartMock = {
  addSeries: vi.fn<(definition: unknown, options?: unknown, paneIndex?: number) => SeriesMock>(
    () => {
      const series = makeSeries()
      if (seriesMock.created.length === 0) {
        // La serie de velas (siempre la primera) deja constancia de sus tiempos:
        // es de donde sale el rango que `fitContent` emite.
        series.setData.mockImplementation((data) => {
          chartEvents.candleTimes = data.map((row) => (row as { time: number }).time)
        })
      }
      seriesMock.created.push(series)
      return series
    },
  ),
  removeSeries: vi.fn<(series: unknown) => void>(),
  remove: vi.fn(),
  options: vi.fn(() => ({ handleScroll: true })),
  applyOptions: vi.fn<(options: unknown) => void>(),
  timeScale: vi.fn(() => timeScaleMock),
  timeScaleMock,
  priceScale: vi.fn(() => priceScaleMock),
  priceScaleMock,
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
// Mismos valores que el enum real (`typings.d.ts`): el formatter del eje compara con él.
export const TickMarkType = { Year: 0, Month: 1, DayOfMonth: 2, Time: 3, TimeWithSeconds: 4 }
