import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
} from 'lightweight-charts'
import { CHART_COLORS } from '@/components/utils/chartData'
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
