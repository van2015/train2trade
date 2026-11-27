import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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
import {
  buildProfileRender,
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type ProfileRender,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'
import {
  nextDrawing,
  nextProfileId,
  snapToCandle,
  type DrawingState,
} from '@/components/utils/profileDrawing'

export interface CandleChartProps {
  /** Ventana de su vista: de ella lee velas/líneas/rango y hacia ella escribe el viewport. */
  window: ChartWindow
  /** Perfiles Fixed Range dibujados (rangos temporales; se calculan sobre las velas expuestas). */
  profiles?: readonly VolumeProfileSpec[]
  /** Ajustes globales del perfil (filas, modo, value area, estilo). */
  profileSettings?: VolumeProfileSettings
  /** Modo "añadir rango" armado por el panel de indicadores. */
  drawing?: boolean
  /** Al cerrar un rango (o cancelar) devuelve la lista completa de perfiles. */
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  /** Al completar/cancelar el dibujo, con `false` (desarma el modo). */
  onDrawingChange?: (drawing: boolean) => void
}

/**
 * Gráfico de velas con volumen, indicadores y perfiles FRVP: solo pinta lo que
 * expone su ventana y le devuelve el rango visible (`setVisibleRange`). El
 * viewport solo lo aplican el montaje y los cambios de rango de la ventana: los
 * datos nuevos no lo tocan, y el rango que reporta el propio chart ya está
 * aplicado (se conservan la escala y el hueco al panear hacia el futuro).
 */
export function CandleChart({
  window: store,
  profiles = [],
  profileSettings = DEFAULT_VOLUME_PROFILE_SETTINGS,
  drawing = false,
  onProfilesChange,
  onDrawingChange,
}: CandleChartProps) {
  const win = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const candles = win.candles
  const lines = win.lines

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const lineSeriesRef = useRef(new Map<string, ISeriesApi<'Line'>>())
  const candlesBySecondRef = useRef(new Map<number, Candle>())
  const candlesRef = useRef(candles)
  const profilePrimitiveRef = useRef<VolumeProfilePrimitive | null>(null)
  /** Rango que el chart ya muestra (el aplicado o el que él mismo reporta). */
  const viewportRef = useRef<TimeRange | null>(null)
  /** Estado de la máquina de dibujo (los handlers se registran una vez). */
  const drawingStateRef = useRef<DrawingState>({ phase: 'idle' })
  /** Últimos props para los handlers del chart (registrados al montar). */
  const drawPropsRef = useRef({ profiles, drawing, onProfilesChange, onDrawingChange })
  const [hovered, setHovered] = useState<Candle | null>(null)

  // Render de los perfiles: función pura de las velas expuestas + specs + ajustes
  // (sin memoria: recortar directamente equivale a calcular completo y recortar).
  const renders = useMemo(
    () =>
      profiles
        .map((spec) => buildProfileRender(candles, spec, profileSettings))
        .filter((render): render is ProfileRender => render !== null),
    [candles, profiles, profileSettings],
  )

  useEffect(() => {
    drawPropsRef.current = { profiles, drawing, onProfilesChange, onDrawingChange }
  })

  useEffect(() => {
    profilePrimitiveRef.current?.setRenders(renders)
  }, [renders])

  useEffect(() => {
    if (drawing) return
    drawingStateRef.current = { phase: 'idle' }
    profilePrimitiveRef.current?.setDraft(null)
  }, [drawing])

  useEffect(() => {
    if (!drawing) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      drawingStateRef.current = { phase: 'idle' }
      profilePrimitiveRef.current?.setDraft(null)
      drawPropsRef.current.onDrawingChange?.(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawing])

  /**
   * Aplica el rango de la ventana al chart. No actúa si ya es equivalente a lo
   * que el chart muestra: el rango que emite el propio chart (con `to` recortado
   * a la última vela) queda marcado como aplicado para no re-afirmarlo —
   * reafirmarlo cerraría el hueco y recalcularía la escala (`barSpacing`).
   */
  const applyViewport = (range: TimeRange) => {
    const chart = chartRef.current
    // Sin datos no hay viewport que fijar (ni que marcar como aplicado).
    if (chart === null || candles.length === 0) return
    const applied = viewportRef.current
    if (applied !== null && equivalentRanges(range, applied)) return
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

    const profilePrimitive = new VolumeProfilePrimitive()
    candleSeries.attachPrimitive(profilePrimitive)
    // El effect de renders corre antes que este al montar: siembra el primitive.
    profilePrimitive.setRenders(renders)

    chartRef.current = chart
    candleSeriesRef.current = candleSeries
    volumeSeriesRef.current = volumeSeries
    profilePrimitiveRef.current = profilePrimitive

    chart.subscribeCrosshairMove((param) => {
      const time = param.time
      if (typeof time !== 'number') {
        setHovered(null)
      } else {
        setHovered(candlesBySecondRef.current.get(time) ?? null)
      }

      const state = drawingStateRef.current
      if (!drawPropsRef.current.drawing || state.phase !== 'anchored' || typeof time !== 'number') {
        profilePrimitive.setDraft(null)
        return
      }
      const snapped = snapToCandle(candlesRef.current, time * 1000)
      profilePrimitive.setDraft(snapped === null ? null : { from: state.from, to: snapped })
    })

    // Modo "añadir rango": primer clic ancla, segundo cierra el rango (snapeado a vela).
    // Se usan los eventos nativos del contenedor en vez de `chart.subscribeClick`:
    // la librería clasifica los clics con una ventana de 500 ms y se come el
    // segundo (doble-clic o descarte) → el dibujo perdería el cierre del rango.
    let downPoint: { x: number; y: number } | null = null
    const onMouseDown = (event: MouseEvent) => {
      downPoint = { x: event.clientX, y: event.clientY }
    }
    const onClick = (event: MouseEvent) => {
      if (downPoint === null) return
      // Mismo umbral que CancelClickManhattanDistance: arrastre/pan ≠ clic.
      const moved = Math.abs(event.clientX - downPoint.x) + Math.abs(event.clientY - downPoint.y)
      downPoint = null
      if (moved >= 5) return
      if (!drawPropsRef.current.drawing) return

      const rect = container.getBoundingClientRect()
      const time = chart.timeScale().coordinateToTime(event.clientX - rect.left)
      if (typeof time !== 'number') return
      const snapped = snapToCandle(candlesRef.current, time * 1000)
      if (snapped === null) return

      const outcome = nextDrawing(drawingStateRef.current, { kind: 'click', time: snapped })
      drawingStateRef.current = outcome.state
      if (outcome.committed === undefined) return

      const { from, to } = outcome.committed
      drawPropsRef.current.onProfilesChange?.([
        ...drawPropsRef.current.profiles,
        { id: nextProfileId(), from, to },
      ])
      drawPropsRef.current.onDrawingChange?.(false)
      profilePrimitive.setDraft(null)
    }
    container.addEventListener('mousedown', onMouseDown)
    container.addEventListener('click', onClick)

    // El viewport del chart escribe la ventana (zoom persistente por pestaña).
    chart.timeScale().subscribeVisibleTimeRangeChange((visible) => {
      if (visible === null) return
      const from = typeof visible.from === 'number' ? visible.from * 1000 : null
      const to = typeof visible.to === 'number' ? visible.to * 1000 : null
      if (from === null || to === null) return
      // El chart es la autoridad sobre lo que muestra: queda marcado como
      // aplicado para no re-afirmarlo — su `to` viene recortado a la última
      // vela y re-aplicarlo cerraría el hueco y recalcularía la escala.
      viewportRef.current = { from, to }
      store.setVisibleRange({ from, to })
    })

    return () => {
      container.removeEventListener('mousedown', onMouseDown)
      container.removeEventListener('click', onClick)
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      volumeSeriesRef.current = null
      profilePrimitiveRef.current = null
      lineSeriesRef.current.clear()
      candlesBySecondRef.current.clear()
    }
  }, [])

  useEffect(() => {
    candlesBySecondRef.current = new Map(
      candles.map((candle) => [toChartTime(candle.time), candle]),
    )
    candlesRef.current = candles

    const chart = chartRef.current
    const candleSeries = candleSeriesRef.current
    const volumeSeries = volumeSeriesRef.current
    if (chart === null || candleSeries === null || volumeSeries === null) return

    const lastClose = candles[candles.length - 1]?.close ?? 0
    candleSeries.applyOptions({ priceFormat: { type: 'price', ...priceFormatFor(lastClose) } })
    candleSeries.setData(toCandlestickData(candles))
    volumeSeries.setData(toVolumeData(candles))
    // Datos nuevos: el viewport no se toca (la librería conserva el rango lógico).
    applyViewport(win.range)
  }, [candles])

  useEffect(() => {
    applyViewport(win.range)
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
