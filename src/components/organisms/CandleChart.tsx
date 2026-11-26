import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
} from 'lightweight-charts'
import type { TimeRange } from '@/api/marketDataProvider'
import { equivalentRanges, type ChartWindow } from '@/components/hooks/useChartWindow'
import { Candle } from '@/domain/candles/candle'
import {
  CHART_COLORS,
  formatChartPrice,
  formatChartTime,
  priceFormatFor,
  toChartTime,
  toCandlestickData,
  toVolumeData,
} from '@/components/utils/chartData'
import { syncLineSeries } from '@/components/utils/lineSeries'

export interface CandleChartProps {
  /** Ventana de su vista: de ella lee velas/líneas/rango y hacia ella escribe el viewport. */
  window: ChartWindow
}

/**
 * Gráfico de velas con volumen e indicadores: solo pinta lo que expone su
 * ventana y le devuelve el rango visible (`setVisibleRange`). El zoom no se
 * recalcula al cambiar de indicador; con datos nuevos reaplica el rango de la
 * ventana (y sin rango decidido, `fitContent`).
 */
export function CandleChart({ window: store }: CandleChartProps) {
  const win = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const candles = win.candles
  const lines = win.lines

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const lineSeriesRef = useRef(new Map<string, ISeriesApi<'Line'>>())
  const candlesBySecondRef = useRef(new Map<number, Candle>())
  /** Último rango aplicado al chart: suprime el eco `setData` → evento de rango. */
  const viewportRef = useRef<TimeRange | null>(null)
  const [hovered, setHovered] = useState<Candle | null>(null)

  const applyViewport = (range: TimeRange, force: boolean) => {
    const chart = chartRef.current
    if (chart === null) return
    const applied = viewportRef.current
    if (!force && applied !== null && equivalentRanges(range, applied)) return
    viewportRef.current = range
    if (range.from !== undefined && range.to !== undefined) {
      chart.timeScale().setVisibleRange({
        from: toChartTime(range.from),
        to: toChartTime(range.to),
      })
    } else {
      chart.timeScale().fitContent()
    }
  }

  useEffect(() => {
    const container = containerRef.current
    if (container === null) return

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: CHART_COLORS.background },
        textColor: CHART_COLORS.text,
        fontSize: 12,
      },
      grid: {
        vertLines: { color: CHART_COLORS.grid },
        horzLines: { color: CHART_COLORS.grid },
      },
      rightPriceScale: { borderColor: CHART_COLORS.border },
      timeScale: { borderColor: CHART_COLORS.border, timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
      handleScale: true,
      handleScroll: true,
    })

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: CHART_COLORS.up,
      downColor: CHART_COLORS.down,
      borderUpColor: CHART_COLORS.up,
      borderDownColor: CHART_COLORS.down,
      wickUpColor: CHART_COLORS.up,
      wickDownColor: CHART_COLORS.down,
      priceLineVisible: false,
    })

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      priceLineVisible: false,
      lastValueVisible: false,
    })
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } })

    chartRef.current = chart
    candleSeriesRef.current = candleSeries
    volumeSeriesRef.current = volumeSeries

    chart.subscribeCrosshairMove((param) => {
      const time = param.time
      if (typeof time !== 'number') {
        setHovered(null)
        return
      }
      setHovered(candlesBySecondRef.current.get(time) ?? null)
    })

    // El viewport del chart escribe la ventana (zoom persistente por pestaña).
    chart.timeScale().subscribeVisibleTimeRangeChange((visible) => {
      if (visible === null) return
      const from = typeof visible.from === 'number' ? visible.from * 1000 : null
      const to = typeof visible.to === 'number' ? visible.to * 1000 : null
      if (from === null || to === null) return
      store.setVisibleRange({ from, to })
    })

    return () => {
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      volumeSeriesRef.current = null
      lineSeriesRef.current.clear()
      candlesBySecondRef.current.clear()
    }
  }, [])

  useEffect(() => {
    candlesBySecondRef.current = new Map(
      candles.map((candle) => [toChartTime(candle.time), candle]),
    )

    const chart = chartRef.current
    const candleSeries = candleSeriesRef.current
    const volumeSeries = volumeSeriesRef.current
    if (chart === null || candleSeries === null || volumeSeries === null) return

    const lastClose = candles[candles.length - 1]?.close ?? 0
    candleSeries.applyOptions({ priceFormat: { type: 'price', ...priceFormatFor(lastClose) } })
    candleSeries.setData(toCandlestickData(candles))
    volumeSeries.setData(toVolumeData(candles))
    applyViewport(win.range, true)
  }, [candles])

  useEffect(() => {
    applyViewport(win.range, false)
  }, [win.range])

  useEffect(() => {
    const chart = chartRef.current
    if (chart === null) return

    syncLineSeries(chart, lineSeriesRef.current, lines)
  }, [lines])

  const lastCandle = candles[candles.length - 1]
  const legend = hovered ?? lastCandle ?? null

  return (
    <div className="candle-chart">
      <div className="candle-chart__canvas" ref={containerRef} />
      {legend !== null && (
        <div className="candle-chart__legend" data-testid="chart-legend">
          <span className="candle-chart__legend-time">{formatChartTime(legend.time)}</span>
          <span>
            Apertura <b>{formatChartPrice(legend.open)}</b>
          </span>
          <span>
            Máximo <b>{formatChartPrice(legend.high)}</b>
          </span>
          <span>
            Mínimo <b>{formatChartPrice(legend.low)}</b>
          </span>
          <span>
            Cierre{' '}
            <b className={legend.isBullish ? 'is-up' : 'is-down'}>
              {formatChartPrice(legend.close)}
            </b>
          </span>
          <span>
            Volumen <b>{formatChartPrice(legend.volume)}</b>
          </span>
        </div>
      )}
      {candles.length === 0 && (
        <div className="candle-chart__empty" data-testid="chart-empty">
          Sin datos para mostrar. Importa un CSV o descarga velas del exchange.
        </div>
      )}
    </div>
  )
}
