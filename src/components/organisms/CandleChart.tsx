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
import { bindChartPointer } from '@/components/utils/chartPointer'
import {
  buildProfileRender,
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type ProfileRender,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'
import {
  boxGeometry,
  nextBoxDrawing,
  nextBoxId,
  DEFAULT_BOX_STYLE,
  type BoxDrawingState,
  type BoxStyle,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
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
  /** Cajas dibujadas sobre el chart (se pintan en la capa superior). */
  boxes?: readonly ChartBox[]
  /** Estilo de las cajas nuevas (el de cada caja ya colocada lo lleva ella). */
  boxStyle?: BoxStyle
  /** Modo "añadir caja" armado por el panel de indicadores. */
  boxTool?: boolean
  /** Caja seleccionada: se marca con un marco de acento. */
  selectedBoxId?: string | null
  /** Al cerrar una caja (o borrarla desde el panel o con Supr) lista completa. */
  onBoxesChange?: (boxes: ChartBox[]) => void
  /** Al armar/desarmar el modo caja, con `false` al cerrar una caja. */
  onBoxToolChange?: (armed: boolean) => void
  /** Clic sobre una caja (su id) o sobre el fondo (`null`). */
  onSelectedBoxChange?: (id: string | null) => void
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
  boxes = [],
  boxStyle = DEFAULT_BOX_STYLE,
  boxTool = false,
  selectedBoxId = null,
  onProfilesChange,
  onDrawingChange,
  onBoxesChange,
  onBoxToolChange,
  onSelectedBoxChange,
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
  const boxPrimitiveRef = useRef<BoxDrawingPrimitive | null>(null)
  /** Rango que el chart ya muestra (el aplicado o el que él mismo reporta). */
  const viewportRef = useRef<TimeRange | null>(null)
  /** Estado de la máquina de dibujo de perfiles (los handlers se registran una vez). */
  const drawingStateRef = useRef<DrawingState>({ phase: 'idle' })
  /** Estado de la máquina de dibujo de cajas. */
  const boxStateRef = useRef<BoxDrawingState>({ phase: 'idle' })
  /** Últimos props para los handlers del chart (registrados al montar). */
  const drawPropsRef = useRef({
    profiles,
    drawing,
    onProfilesChange,
    onDrawingChange,
    boxes,
    boxStyle,
    boxTool,
    selectedBoxId,
    onBoxesChange,
    onBoxToolChange,
    onSelectedBoxChange,
  })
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
    drawPropsRef.current = {
      profiles,
      drawing,
      onProfilesChange,
      onDrawingChange,
      boxes,
      boxStyle,
      boxTool,
      selectedBoxId,
      onBoxesChange,
      onBoxToolChange,
      onSelectedBoxChange,
    }
  })

  useEffect(() => {
    profilePrimitiveRef.current?.setRenders(renders)
  }, [renders])

  useEffect(() => {
    boxPrimitiveRef.current?.setBoxes(boxes)
  }, [boxes])

  useEffect(() => {
    boxPrimitiveRef.current?.setSelected(selectedBoxId)
  }, [selectedBoxId])

  useEffect(() => {
    if (drawing) return
    drawingStateRef.current = { phase: 'idle' }
    profilePrimitiveRef.current?.setDraft(null)
  }, [drawing])

  useEffect(() => {
    if (boxTool) return
    boxStateRef.current = { phase: 'idle' }
    boxPrimitiveRef.current?.setDraft(null)
  }, [boxTool])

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

  useEffect(() => {
    if (!boxTool) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      boxStateRef.current = { phase: 'idle' }
      boxPrimitiveRef.current?.setDraft(null)
      drawPropsRef.current.onBoxToolChange?.(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [boxTool])

  /**
   * Selección con teclado: Escape deselecciona (si no hay modo armado, que ya
   * lo suyo) y Supr/Retroceso borra la caja seleccionada. El foco dentro de un
   * campo del panel no cuenta: borrar mientras se escribe escribe.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return

      const props = drawPropsRef.current
      if (event.key === 'Escape') {
        if (props.drawing || props.boxTool || props.selectedBoxId === null) return
        props.onSelectedBoxChange?.(null)
        return
      }
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (props.selectedBoxId === null) return
      props.onBoxesChange?.(props.boxes.filter((box) => box.id !== props.selectedBoxId))
      props.onSelectedBoxChange?.(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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

    const boxPrimitive = new BoxDrawingPrimitive()
    candleSeries.attachPrimitive(boxPrimitive)
    // Ídem: los effects de boxes/selección ya han pasado.
    boxPrimitive.setBoxes(boxes)
    boxPrimitive.setSelected(selectedBoxId)

    chartRef.current = chart
    candleSeriesRef.current = candleSeries
    volumeSeriesRef.current = volumeSeries
    profilePrimitiveRef.current = profilePrimitive
    boxPrimitiveRef.current = boxPrimitive

    /** Precio bajo un px vertical del panel; `null` sin escala de precios. */
    const priceAt = (y: number): number | null => candleSeries.coordinateToPrice(y)

    // Puntero del chart en una sola forma: eventos nativos vía `bindChartPointer`
    // (hover de la leyenda + dibujo de rangos + dibujo/selección de cajas). Por
    // qué no las suscripciones de puntero de la librería, en `utils/chartPointer.ts`.
    const unbindPointer = bindChartPointer(container, {
      timeAt: (x) => {
        const time = chart.timeScale().coordinateToTime(x)
        return typeof time === 'number' ? time : null
      },
      onHover: (point) => {
        if (point === null) {
          setHovered(null)
          profilePrimitive.setDraft(null)
          boxPrimitive.setDraft(null)
          return
        }
        setHovered(candlesBySecondRef.current.get(point.time) ?? null)

        const state = drawingStateRef.current
        if (!drawPropsRef.current.drawing || state.phase !== 'anchored') {
          profilePrimitive.setDraft(null)
        } else {
          const snapped = snapToCandle(candlesRef.current, point.time * 1000)
          profilePrimitive.setDraft(snapped === null ? null : { from: state.from, to: snapped })
        }

        const boxState = boxStateRef.current
        const price = priceAt(point.y)
        if (!drawPropsRef.current.boxTool || boxState.phase !== 'anchored' || price === null) {
          boxPrimitive.setDraft(null)
          return
        }
        boxPrimitive.setDraft({
          geometry: boxGeometry(boxState.corner, { time: point.time * 1000, price }),
          style: drawPropsRef.current.boxStyle,
        })
      },
      onSelect: (point) => {
        const props = drawPropsRef.current

        if (props.drawing) {
          const snapped = snapToCandle(candlesRef.current, point.time * 1000)
          if (snapped === null) return

          const outcome = nextDrawing(drawingStateRef.current, { kind: 'click', time: snapped })
          drawingStateRef.current = outcome.state
          if (outcome.committed === undefined) return

          const { from, to } = outcome.committed
          props.onProfilesChange?.([...props.profiles, { id: nextProfileId(), from, to }])
          props.onDrawingChange?.(false)
          profilePrimitive.setDraft(null)
          return
        }

        if (props.boxTool) {
          const price = priceAt(point.y)
          if (price === null) return

          const outcome = nextBoxDrawing(boxStateRef.current, {
            kind: 'click',
            point: { time: point.time * 1000, price },
          })
          boxStateRef.current = outcome.state
          const committed = outcome.committed
          if (committed === undefined) return

          // Caja nueva: estilo por defecto vigente, seleccionada y modo desarmado.
          const box: ChartBox = { id: nextBoxId(), ...committed, style: props.boxStyle }
          props.onBoxesChange?.([...props.boxes, box])
          props.onSelectedBoxChange?.(box.id)
          props.onBoxToolChange?.(false)
          boxPrimitive.setDraft(null)
          return
        }

        props.onSelectedBoxChange?.(boxPrimitive.hitTest(point.x, point.y)?.externalId ?? null)
      },
    })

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
      unbindPointer()
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      volumeSeriesRef.current = null
      profilePrimitiveRef.current = null
      boxPrimitiveRef.current = null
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
