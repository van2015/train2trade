import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { IChartApi, ISeriesApi } from 'lightweight-charts'
import type { TimeRange } from '@/api/marketDataProvider'
import { equivalentRanges, type ChartWindow } from '@/components/hooks/useChartWindow'
import { Candle } from '@/domain/candles/candle'
import {
  formatChartPrice,
  formatChartTime,
  priceFormatFor,
  toChartTime,
  toCandlestickData,
  toVolumeData,
} from '@/components/utils/chartData'
import { syncLineSeries } from '@/components/utils/lineSeries'
import { bindChartPointer } from '@/components/utils/chartPointer'
import { bindViewportGate } from '@/components/utils/viewportGate'
import { createCandleChart } from '@/components/utils/chartSetup'
import { createDrawPointerHandlers, type DrawPointerProps } from '@/components/utils/drawPointer'
import { createGapScale } from '@/components/utils/chartTimeScale'
import { DrawingToolbar } from '@/components/molecules/DrawingToolbar'
import type { DrawingTool } from '@/components/utils/drawingTool'
import {
  buildProfileRender,
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type ProfileRender,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'
import {
  DEFAULT_BOX_STYLE,
  type BoxDrawingState,
  type BoxStyle,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
import { type DrawingState } from '@/components/utils/profileDrawing'

export interface CandleChartProps {
  /** Ventana de su vista: de ella lee velas/líneas/rango y hacia ella escribe el viewport. */
  window: ChartWindow
  /** Perfiles Fixed Range dibujados (rangos temporales; se calculan sobre las velas expuestas). */
  profiles?: readonly VolumeProfileSpec[]
  /** Ajustes globales del perfil (filas, modo, value area, estilo). */
  profileSettings?: VolumeProfileSettings
  /** Herramienta de dibujo armada en la toolbar (D6) + su callback. */
  tool?: DrawingTool | null
  onToolChange?: (tool: DrawingTool | null) => void
  /** Al cerrar un rango (o cancelar) devuelve la lista completa de perfiles. */
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  /** Cajas dibujadas sobre el chart (se pintan en la capa superior). */
  boxes?: readonly ChartBox[]
  /** Estilo de las cajas nuevas (el de cada caja ya colocada lo lleva ella). */
  boxStyle?: BoxStyle
  /** Caja seleccionada: se marca con un marco de acento. */
  selectedBoxId?: string | null
  /** Perfil seleccionado: muestra sus tiradores de extremo. */
  selectedProfileId?: string | null
  /** Al cerrar una caja (o borrarla desde el panel o con Supr) lista completa. */
  onBoxesChange?: (boxes: ChartBox[]) => void
  /** Clic sobre una caja (su id) o sobre el fondo (`null`). */
  onSelectedBoxChange?: (id: string | null) => void
  /** Clic sobre un perfil (su id) o sobre el fondo (`null`); exclusivo con cajas. */
  onSelectedProfileChange?: (id: string | null) => void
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
  }
  const drawPropsRef = useRef(drawProps)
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

    // Escala con hueco (D4): el puntero y los primitives comparten la misma
    // conversión tiempo/precio ↔ px, también fuera de los datos.
    const scale = createGapScale(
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
      () => candlesRef.current,
    )

    // La misma escala para pintar y para seleccionar (D4).
    profilePrimitive.setScale(scale)
    boxPrimitive.setScale(scale)

    const unbindPointer = bindChartPointer(
      container,
      createDrawPointerHandlers({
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
      }),
    )

    // El viewport del chart escribe la ventana (zoom persistente por pestaña),
    // gateado por gesto: un arrastre o un zoom emiten un rango por frame y la
    // ventana solo necesita el último de cada gesto (una petición por gesto).
    const gate = bindViewportGate(container, (range) => store.setVisibleRange(range))
    chart.timeScale().subscribeVisibleTimeRangeChange((visible) => {
      if (visible === null) return
      // lightweight-charts recorta el rango visible a [primera, última] vela:
      // el hueco que se ve (más allá de los datos) no llega a la ventana, que
      // así nunca pide lo que falta fuera de los extremos. El rango LÓGICO sí
      // llega sin recortar (fraccional) y la GapScale lo traduce — la misma
      // conversión de pintado, hit test y puntero (D4); el valor de la librería
      // queda de respaldo (p. ej. sin velas).
      const logical = chart.timeScale().getVisibleLogicalRange()
      const scaleFrom = logical === null ? null : scale.timeAtIndex(logical.from)
      const scaleTo = logical === null ? null : scale.timeAtIndex(logical.to)
      const from = scaleFrom ?? (typeof visible.from === 'number' ? visible.from * 1000 : null)
      const to = scaleTo ?? (typeof visible.to === 'number' ? visible.to * 1000 : null)
      if (from === null || to === null) return
      // El rango emitido queda marcado como «aplicado» para no reafirmarlo:
      // re-aplicar un equivalente cerraría el hueco y recalcularía la escala.
      viewportRef.current = { from, to }
      gate.push({ from, to })
    })

    return () => {
      gate.unbind()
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
      <DrawingToolbar tool={tool} onToolChange={onToolChange} />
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
