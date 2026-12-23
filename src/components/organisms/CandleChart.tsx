import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { IChartApi, IPriceLine, ISeriesApi } from 'lightweight-charts'
import type { TimeRange } from '@/api/marketDataProvider'
import { equivalentRanges, type ChartWindow } from '@/components/hooks/useChartWindow'
import { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import type { PriceAlert } from '@/domain/alerts/priceAlert'
import { formatChartPrice, formatChartTime, priceFormatFor } from '@/components/utils/chartFormat'
import { formatCloseCountdown, remainingToClose } from '@/components/utils/closeCountdown'
import { CHART_COLORS } from '@/components/utils/chartColors'
import { toChartTime, toCandlestickData, toVolumeData } from '@/components/utils/chartData'
import { syncLineSeries } from '@/components/utils/lineSeries'
import { syncLastPriceLine } from '@/components/utils/lastPriceLine'
import { syncAlertLines } from '@/components/utils/alertLines'
import { bindPriceScaleWheel } from '@/components/utils/priceScaleWheel'
import { bindChartPointer, type ChartPointerPoint } from '@/components/utils/chartPointer'
import {
  bindChartViewport,
  createCandleChart,
  createChartScale,
  crosshairTimeFormatter,
} from '@/components/utils/chartSetup'
import { createDrawPointerHandlers } from '@/components/utils/drawPointer'
import { type DrawingsState, type DrawPointerProps } from '@/components/utils/drawings'
import { DrawingToolbar } from '@/components/molecules/DrawingToolbar'
import {
  buildProfileRender,
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type ProfileRender,
} from '@/components/utils/volumeProfileData'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'
import { DEFAULT_BOX_STYLE, type BoxDrawingState } from '@/components/utils/boxDrawing'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
import { type DrawingState } from '@/components/utils/profileDrawing'

export interface CandleChartProps {
  /** Ventana de su vista: de ella lee velas/líneas/rango y hacia ella escribe el viewport. */
  window: ChartWindow
  /**
   * Dibujos sobre el chart: perfiles FRVP, cajas, herramienta armada y
   * selección + sus callbacks. Cada campo es opcional y aquí se resuelve con
   * su default (los handlers del puntero leen la forma ya resuelta).
   */
  drawings?: Partial<DrawingsState>
  /** Alertas de precio del par activo (plan `price-alerts-plan.md`, D8). */
  alerts?: readonly PriceAlert[]
  /** Clic derecho → «Añadir alerta al precio del cursor» (D6); sin él no hay menú. */
  onAlertAdd?: (price: number) => void
  /**
   * Timeframe de la vista: habilita el contador de cierre de vela junto a la
   * etiqueta del precio (plan `candle-close-countdown-plan.md`, D1/D5) — solo
   * lo pasa la pestaña Gráfico; replay/test-forward quedan sin contador.
   */
  timeframe?: Timeframe
  /**
   * Series finas de los perfiles FRVP (plan `frvp-lower-timeframe-plan.md`,
   * T5): `specId → serie de su temporalidad de cálculo`. Sin entrada para un
   * perfil se pintan las velas de la ventana (fallback D7).
   */
  profileSeries?: ReadonlyMap<string, readonly Candle[]>
}

interface DisarmToolConfig {
  armed: boolean
  /** Resetea la máquina de la herramienta (y su draft) al desarmar. */
  disarm: () => void
  /** Con Escape: desactiva el modo en el padre. */
  notifyOff?: () => void
}

/**
 * Desarma la herramienta al soltar su prop o con Escape (D6: una sola a la
 * vez). Los callbacks solo leen refs, así que los effects dependen de `armed` y
 * de nada más.
 */
function useDisarmTool({ armed, disarm, notifyOff }: DisarmToolConfig) {
  useEffect(() => {
    if (!armed) disarm()
  }, [armed])

  useEffect(() => {
    if (!armed) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      disarm()
      notifyOff?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [armed])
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
  drawings,
  alerts,
  onAlertAdd,
  timeframe,
  profileSeries,
}: CandleChartProps) {
  const {
    profiles = [],
    profileSettings = DEFAULT_VOLUME_PROFILE_SETTINGS,
    tool = null,
    boxes = [],
    boxStyle = DEFAULT_BOX_STYLE,
    selectedBoxId = null,
    selectedProfileId = null,
    onProfilesChange,
    onToolChange,
    onBoxesChange,
    onSelectedBoxChange,
    onSelectedProfileChange,
  } = drawings ?? {}

  const win = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const candles = win.candles
  const lines = win.lines

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const lineSeriesRef = useRef(new Map<string, ISeriesApi<'Line'>>())
  /** Línea punteada del precio actual; nace con las velas y muere con el chart. */
  const lastPriceLineRef = useRef<IPriceLine | null>(null)
  /** Líneas de precio de las alertas activas (id → línea), patrón idem. */
  const alertLinesRef = useRef(new Map<string, IPriceLine>())
  /** Props de alerta actuales para los handlers registrados una vez (montaje). */
  const alertPropsRef = useRef({ alerts, onAlertAdd })
  alertPropsRef.current = { alerts, onAlertAdd }
  /** Menú contextual de alerta: posición (px relativos al contenedor) y precio. */
  const [alertMenu, setAlertMenu] = useState<{ x: number; y: number; price: number } | null>(null)
  const candlesBySecondRef = useRef(new Map<number, Candle>())
  const candlesRef = useRef(candles)
  /** Rango visible: con él se calculan los extremos de un dibujo en el hueco (D5). */
  const rangeRef = useRef(win.range)
  const profilePrimitiveRef = useRef<VolumeProfilePrimitive | null>(null)
  const boxPrimitiveRef = useRef<BoxDrawingPrimitive | null>(null)
  /** Rango que el chart ya muestra (el aplicado o el que él mismo reporta). */
  const viewportRef = useRef<TimeRange | null>(null)
  /** Estado de la máquina de dibujo de perfiles (los handlers se registran una vez). */
  const drawingStateRef = useRef<DrawingState>({ phase: 'idle' })
  /** Estado de la máquina de dibujo de cajas. */
  const boxStateRef = useRef<BoxDrawingState>({ phase: 'idle' })
  /** Props que leen los handlers del puntero (se registran al montar). */
  const drawProps: DrawPointerProps = {
    profiles,
    tool,
    onToolChange,
    onProfilesChange,
    boxes,
    boxStyle,
    selectedBoxId,
    onBoxesChange,
    onSelectedBoxChange,
    selectedProfileId,
    onSelectedProfileChange,
    // Ancho de la vela ancla con la que se fija `toExclusive` al dibujar (plan
    // `frvp-lower-timeframe-plan.md` D5): sin timeframe —renders de prueba—
    // solo se incluye la propia vela ancla (el corte de siempre).
    profileAnchorMs: timeframe?.ms ?? 1,
  }
  const drawPropsRef = useRef(drawProps)
  const [hovered, setHovered] = useState<Candle | null>(null)
  // Contador de cierre (plan `candle-close-countdown-plan.md`, D4): el tick de
  // 1 s fuerza el recálculo del chip; solo con velas y timeframe, limpio al
  // desmontar. El valor no se lee: cambiarlo es lo que re-renderiza.
  const [, setCountdownTick] = useState(0)
  const hasCandles = candles.length > 0
  useEffect(() => {
    if (!hasCandles || timeframe === undefined) return
    const id = setInterval(() => setCountdownTick((value) => value + 1), 1000)
    return () => clearInterval(id)
  }, [hasCandles, timeframe])

  // Render de los perfiles: función pura de las velas expuestas + specs + ajustes
  // (sin memoria: recortar directamente equivale a calcular completo y recortar).
  // Cada perfil usa su **serie fina** si la hay (plan frvp-lower-timeframe) y,
  // si no, las velas de la ventana (fallback D7).
  const renders = useMemo(
    () =>
      profiles
        .map((spec) =>
          buildProfileRender(profileSeries?.get(spec.id) ?? candles, spec, profileSettings),
        )
        .filter((render): render is ProfileRender => render !== null),
    [candles, profileSeries, profiles, profileSettings],
  )

  useEffect(() => {
    drawPropsRef.current = drawProps
    rangeRef.current = win.range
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
    profilePrimitiveRef.current?.setSelected(selectedProfileId)
  }, [selectedProfileId])

  useDisarmTool({
    armed: tool !== null,
    // Se resetean las dos máquinas: al correr este effect el `tool` de este
    // render ya es `null`, así que no se puede saber cuál estaba armada.
    disarm: () => {
      drawingStateRef.current = { phase: 'idle' }
      profilePrimitiveRef.current?.setDraft(null)
      boxStateRef.current = { phase: 'idle' }
      boxPrimitiveRef.current?.setDraft(null)
    },
    notifyOff: () => drawPropsRef.current.onToolChange?.(null),
  })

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
        if (props.tool !== null) return
        if (props.selectedBoxId !== null) {
          props.onSelectedBoxChange?.(null)
          return
        }
        props.onSelectedProfileChange?.(null)
        return
      }
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (props.selectedBoxId !== null) {
        props.onBoxesChange?.(props.boxes.filter((box) => box.id !== props.selectedBoxId))
        props.onSelectedBoxChange?.(null)
        return
      }
      if (props.selectedProfileId !== null) {
        props.onProfilesChange?.(
          props.profiles.filter((profile) => profile.id !== props.selectedProfileId),
        )
        props.onSelectedProfileChange?.(null)
      }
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

    const { chart, candleSeries, volumeSeries, profilePrimitive, boxPrimitive } = createCandleChart(
      container,
      { renders, boxes, selectedBoxId },
    )
    chartRef.current = chart
    candleSeriesRef.current = candleSeries
    volumeSeriesRef.current = volumeSeries
    profilePrimitiveRef.current = profilePrimitive
    boxPrimitiveRef.current = boxPrimitive

    // Escala con hueco (D4): la misma conversión tiempo/precio ↔ px para
    // pintar, hit test y puntero, también fuera de los datos.
    const scale = createChartScale(chart, candleSeries, () => candlesRef.current)

    // La misma escala para pintar y para seleccionar (D4).
    profilePrimitive.setScale(scale)
    boxPrimitive.setScale(scale)

    const unbindPointer = bindChartPointer(
      container,
      (() => {
        const handlers = createDrawPointerHandlers({
          chart,
          scale,
          profilePrimitive,
          boxPrimitive,
          candlesRef,
          rangeRef,
          candlesBySecondRef,
          drawingStateRef,
          boxStateRef,
          propsRef: drawPropsRef,
          setHovered,
        })
        // Menú contextual de alertas (plan `price-alerts-plan.md`, D6): solo
        // con `onAlertAdd` cableado (App siempre lo pasa); sin él se conserva
        // el menú nativo. El precio sale de la escala con hueco (D4 del plan
        // de dibujo): `null` fuera del rango ⇒ no hay precio que ofrecer.
        if (alertPropsRef.current.onAlertAdd === undefined) return handlers
        return {
          ...handlers,
          onContextMenu: (point: ChartPointerPoint) => {
            const price = scale.yToPrice(point.y)
            if (price === null) return
            setAlertMenu({ x: point.x, y: point.y, price })
          },
        }
      })(),
    )

    // El viewport del chart escribe la ventana (zoom persistente por pestaña),
    // gateado por gesto: una petición por arrastre/zoom, no por frame.
    const unbindViewport = bindChartViewport(container, chart, scale, {
      markApplied: (range) => {
        viewportRef.current = range
      },
      emit: (range) => store.setVisibleRange(range),
    })

    // Rueda sobre el eje de precios → zoom vertical (la librería solo sabe
    // hacer zoom horizontal con la rueda).
    const unbindPriceWheel = bindPriceScaleWheel(container, chart, candleSeries)

    return () => {
      unbindPriceWheel()
      unbindViewport()
      unbindPointer()
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      volumeSeriesRef.current = null
      profilePrimitiveRef.current = null
      boxPrimitiveRef.current = null
      lineSeriesRef.current.clear()
      lastPriceLineRef.current = null
      candlesBySecondRef.current.clear()
    }
  }, [])

  /**
   * Etiqueta de hora del crosshair (plan `local-timezone-plan.md`, D4): la
   * regla depende del timeframe (UTC en `1d`), así que se re-aplica al
   * cambiarlo — la creación del chart solo conoce el TF del montaje.
   */
  useEffect(() => {
    chartRef.current?.applyOptions({
      localization: { timeFormatter: crosshairTimeFormatter(timeframe) },
    })
  }, [timeframe])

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
    lastPriceLineRef.current = syncLastPriceLine(candleSeries, lastPriceLineRef.current, candles)

    if (candles.length === 0) {
      // Sin datos no hay vista que conservar (par/proveedor nuevo o arranque):
      // con los primeros datos se vuelve a encajar (rango persistido o fitContent).
      viewportRef.current = null
      return
    }
    // Datos nuevos: la vista NO se reajusta — lightweight-charts conserva el
    // rango lógico al hacer `setData`. Solo se encaja si aún no hay vista
    // (primeros datos): re-aplicar aquí el rango de la ventana —que puede estar
    // detrás del chart si el usuario se acababa de mover— haría saltar la vista
    // al llegar los datos.
    if (viewportRef.current === null) applyViewport(win.range)
  }, [candles])

  useEffect(() => {
    applyViewport(win.range)
  }, [win.range])

  useEffect(() => {
    const chart = chartRef.current
    if (chart === null) return

    syncLineSeries(chart, lineSeriesRef.current, lines)
  }, [lines])

  // Líneas de precio de las alertas activas (D8): se sincronizan con cada
  // cambio de la lista — crear activas, retirar disparadas o borradas.
  useEffect(() => {
    const series = candleSeriesRef.current
    if (series === null) return

    alertLinesRef.current = syncAlertLines(series, alertLinesRef.current, alerts ?? [])
  }, [alerts])

  // El menú contextual se cierra con cualquier clic o Escape (D6).
  useEffect(() => {
    if (alertMenu === null) return
    const close = () => setAlertMenu(null)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('click', close)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [alertMenu])

  const lastCandle = candles[candles.length - 1]
  const legend = hovered ?? lastCandle ?? null

  // Chip del contador de cierre (plan `candle-close-countdown-plan.md`, D1):
  // coordenada del último cierre + ms al cierre del periodo actual de reloj
  // (D2). `null` ⇒ oculto: sin timeframe, sin velas, sin chart aún o con el
  // precio fuera de vista del eje.
  let countdown: { top: number; right: number; remaining: number; bullish: boolean } | null = null
  if (
    timeframe !== undefined &&
    lastCandle !== undefined &&
    chartRef.current !== null &&
    candleSeriesRef.current !== null
  ) {
    const top = candleSeriesRef.current.priceToCoordinate(lastCandle.close)
    if (top !== null) {
      countdown = {
        top,
        right: chartRef.current.priceScale('right').width() + 4,
        remaining: remainingToClose(Date.now(), timeframe, lastCandle.time % timeframe.ms),
        bullish: lastCandle.isBullish,
      }
    }
  }

  return (
    <div className="candle-chart">
      <div className="candle-chart__canvas" ref={containerRef} />
      <DrawingToolbar tool={tool} onToolChange={onToolChange} />
      {legend !== null && (
        <div className="candle-chart__legend" data-testid="chart-legend">
          <span className="candle-chart__legend-time">
            {formatChartTime(legend.time, timeframe)}
          </span>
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
      {countdown !== null && (
        <div
          className="candle-chart__countdown"
          data-testid="candle-close-countdown"
          style={{
            top: countdown.top,
            right: countdown.right,
            backgroundColor: countdown.bullish ? CHART_COLORS.up : CHART_COLORS.down,
          }}
        >
          {formatCloseCountdown(countdown.remaining)}
        </div>
      )}
      {candles.length === 0 && (
        <div className="candle-chart__empty" data-testid="chart-empty">
          Sin datos para mostrar. Importa un CSV o descarga velas del exchange.
        </div>
      )}
      {alertMenu !== null && (
        <div
          className="candle-chart__context-menu"
          style={{ left: alertMenu.x, top: alertMenu.y }}
          data-testid="alert-context-menu"
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onAlertAdd?.(alertMenu.price)
              setAlertMenu(null)
            }}
          >
            Añadir alerta al precio {formatChartPrice(alertMenu.price)}
          </button>
        </div>
      )}
    </div>
  )
}
