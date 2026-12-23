import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type TickMarkType,
  type TimeFormatterFn,
} from 'lightweight-charts'
import type { TimeRange } from '@/api/marketDataProvider'
import type { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import { CHART_COLORS } from '@/components/utils/chartColors'
import { formatAxisTick, formatCrosshairTime } from '@/components/utils/chartFormat'
import { toChartTime } from '@/components/utils/chartData'
import { bindViewportGate } from '@/components/utils/viewportGate'
import { createGapScale, type GapScale } from '@/components/utils/chartTimeScale'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
import type { ChartBox } from '@/components/utils/boxDrawing'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'
import type { ProfileRender } from '@/components/utils/volumeProfileData'

export interface CandleChartSetup {
  chart: IChartApi
  candleSeries: ISeriesApi<'Candlestick'>
  volumeSeries: ISeriesApi<'Histogram'>
  profilePrimitive: VolumeProfilePrimitive
  boxPrimitive: BoxDrawingPrimitive
}

/** Estado inicial de los primitivos, que los effects de renders no llegan a sembrar. */
export interface ChartSeed {
  renders: readonly ProfileRender[]
  boxes: readonly ChartBox[]
  selectedBoxId: string | null
}

/**
 * Etiqueta de hora del crosshair según el timeframe (plan
 * `local-timezone-plan.md`, D4): la hora **local** en intradía y la fecha
 * **UTC** en `1d`. El chart se crea sin TF, así que `CandleChart` la vuelve a
 * aplicar con `applyOptions` cuando cambia.
 */
export function crosshairTimeFormatter(timeframe?: Timeframe): TimeFormatterFn<Time> {
  return (time) => (typeof time === 'number' ? formatCrosshairTime(time * 1000, timeframe) : '')
}

/**
 * Crea el chart con sus series (velas + volumen) y adjunta los primitivos de
 * perfiles y cajas; el montaje del componente los guarda en sus refs.
 */
export function createCandleChart(container: HTMLElement, seed: ChartSeed): CandleChartSetup {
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
    timeScale: {
      borderColor: CHART_COLORS.border,
      timeVisible: true,
      secondsVisible: false,
      // D3 (plan local-timezone): fecha en UTC —el día del exchange— y hora
      // en el huso del navegador.
      tickMarkFormatter: (time: Time, tickMarkType: TickMarkType, locale: string) =>
        typeof time === 'number' ? formatAxisTick(time * 1000, tickMarkType, locale) : null,
    },
    // D4: la etiqueta del crosshair depende del timeframe; `CandleChart` la
    // re-aplica al cambiarlo (`crosshairTimeFormatter`).
    localization: { timeFormatter: crosshairTimeFormatter() },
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

  // El effect de renders corre antes que este al montar: siembra el primitive.
  const profilePrimitive = new VolumeProfilePrimitive()
  candleSeries.attachPrimitive(profilePrimitive)
  profilePrimitive.setRenders(seed.renders)

  // Ídem: los effects de boxes/selección ya han pasado.
  const boxPrimitive = new BoxDrawingPrimitive()
  candleSeries.attachPrimitive(boxPrimitive)
  boxPrimitive.setBoxes(seed.boxes)
  boxPrimitive.setSelected(seed.selectedBoxId)

  return { chart, candleSeries, volumeSeries, profilePrimitive, boxPrimitive }
}

/**
 * Escala con hueco (D4) cableada al chart real: el puntero y los primitives
 * comparten la misma conversión tiempo/precio ↔ px, también fuera de los datos.
 */
export function createChartScale(
  chart: IChartApi,
  candleSeries: ISeriesApi<'Candlestick'>,
  getCandles: () => readonly Candle[],
): GapScale {
  return createGapScale(
    {
      timeToX: (time) => chart.timeScale().timeToCoordinate(toChartTime(time)),
      xToTime: (x) => {
        const time = chart.timeScale().coordinateToTime(x)
        return typeof time === 'number' ? time * 1000 : null
      },
      priceToY: (price) => candleSeries.priceToCoordinate(price),
      yToPrice: (y) => {
        const price = candleSeries.coordinateToPrice(y)
        return typeof price === 'number' ? price : null
      },
    },
    getCandles,
  )
}

/** Cómo el chart comunica su viewport a la ventana. */
export interface ChartViewportBinding {
  /** Rango ya mostrado por el chart: `applyViewport` no debe volver a aplicarlo. */
  markApplied(range: TimeRange): void
  /** Rango final (coalescido por el gate de gesto) hacia la ventana. */
  emit(range: TimeRange): void
}

/**
 * Viewport del chart → ventana (zoom persistente por pestaña): el rango que
 * emite la librería pasa por el gate de gesto —un arrastre o una ráfaga de zoom
 * entrega una sola vez— y se emite el rango **lógico**, con los mismos extremos
 * que pintan (D4); el valor de la librería queda de respaldo (p. ej. sin velas).
 *
 * Devuelve el `unbind` del gate; el desmontaje se completa con `chart.remove()`.
 */
export function bindChartViewport(
  container: HTMLElement,
  chart: IChartApi,
  scale: GapScale,
  binding: ChartViewportBinding,
): () => void {
  const gate = bindViewportGate(container, binding.emit)

  chart.timeScale().subscribeVisibleTimeRangeChange((visible) => {
    if (visible === null) return
    // lightweight-charts recorta el rango visible a [primera, última] vela: el
    // hueco que se ve (más allá de los datos) no llega a la ventana, que así
    // nunca pide lo que falta fuera de los extremos. El rango LÓGICO sí llega
    // sin recortar (fraccional) y la GapScale lo traduce.
    const logical = chart.timeScale().getVisibleLogicalRange()
    const scaleFrom = logical === null ? null : scale.timeAtIndex(logical.from)
    const scaleTo = logical === null ? null : scale.timeAtIndex(logical.to)
    const from = scaleFrom ?? (typeof visible.from === 'number' ? visible.from * 1000 : null)
    const to = scaleTo ?? (typeof visible.to === 'number' ? visible.to * 1000 : null)
    if (from === null || to === null) return
    // Queda marcado como «aplicado» para no reafirmarlo: re-aplicar un equivalente
    // cerraría el hueco y recalcularía la escala (barSpacing).
    const range = { from, to }
    binding.markApplied(range)
    gate.push(range)
  })

  return () => gate.unbind()
}
