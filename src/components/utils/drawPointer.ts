import type { HandleScrollOptions, IChartApi } from 'lightweight-charts'
import type { Candle } from '@/domain/candles/candle'
import type { ChartPointerHandlers } from '@/components/utils/chartPointer'
import { toChartTime } from '@/components/utils/chartData'
import type { TimeRange } from '@/api/marketDataProvider'
import type { GapScale } from '@/components/utils/chartTimeScale'
import type { DrawingTool } from '@/components/utils/drawingTool'
import { boxHandleAt, resizeBox } from '@/components/utils/boxDrawing'
import {
  boxGeometry,
  createPositionBox,
  nextBoxDrawing,
  nextBoxId,
  type BoxDrawingState,
  type BoxStyle,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import { positionLevels, resizePositionLevel } from '@/domain/drawings/positionBox'
import {
  nextDrawing,
  nextProfileId,
  profileEdgeAt,
  resizeProfile,
  snapToCandle,
  type DrawingState,
} from '@/components/utils/profileDrawing'
import type { VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import { BoxDrawingPrimitive, type BoxDraft } from '@/components/utils/boxPrimitive'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'

/** Props que los handlers leen en cada evento: se refrescan en cada render. */
export interface DrawPointerProps {
  profiles: readonly VolumeProfileSpec[]
  /** Herramienta armada (D6): `null` ⇒ solo seleccionar/redimensionar. */
  tool: DrawingTool | null
  onToolChange?: (tool: DrawingTool | null) => void
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  boxes: readonly ChartBox[]
  boxStyle: BoxStyle
  selectedBoxId?: string | null
  onBoxesChange?: (boxes: ChartBox[]) => void
  onSelectedBoxChange?: (id: string | null) => void
  selectedProfileId?: string | null
  onSelectedProfileChange?: (id: string | null) => void
}

interface Ref<T> {
  current: T
}

export interface DrawPointerContext {
  /** Para apagar el paneo mientras se arrastra un tirador (D7). */
  chart: IChartApi
  /** Conversión tiempo/precio ↔ px con hueco (D4): la misma que pintan los primitives. */
  scale: GapScale
  profilePrimitive: VolumeProfilePrimitive
  boxPrimitive: BoxDrawingPrimitive
  candlesRef: Ref<readonly Candle[]>
  /** Rango visible actual: con él se calculan los extremos del hueco (D5). */
  rangeRef: Ref<TimeRange>
  candlesBySecondRef: Ref<Map<number, Candle>>
  drawingStateRef: Ref<DrawingState>
  boxStateRef: Ref<BoxDrawingState>
  propsRef: Ref<DrawPointerProps>
  setHovered: (candle: Candle | null) => void
}

/**
 * Handlers del puntero del chart: hover de la leyenda + dibujo de rangos +
 * dibujo/selección de cajas (por qué eventos nativos: `utils/chartPointer.ts`).
 * Leen las props actuales por `propsRef` porque se registran una vez, al montar.
 */
/**
 * Estado del paneo para restaurarlo al soltar. **`options()` devuelve la
 * referencia viva** del objeto interno y `applyOptions({handleScroll})` fusiona
 * el booleano *dentro* de ese mismo objeto (merge recursivo de la librería): si
 * se guarda la referencia, al restaurarla ya vale `false` y el chart se queda
 * sin paneo hasta recargar.
 */
/** Extremos de precio y tiempo de las velas en pantalla (D5); sin velas → null. */
function visiblePriceRange(
  candles: readonly Candle[],
  range: TimeRange,
): { low: number; high: number; lastTime: number } | null {
  if (candles.length === 0) return null
  const from = range.from ?? -Infinity
  const to = range.to ?? Infinity
  const visible = candles.filter((candle) => candle.time >= from && candle.time <= to)
  const source = visible.length > 0 ? visible : candles

  let low = Infinity
  let high = -Infinity
  let lastTime = -Infinity
  for (const candle of source) {
    if (candle.low < low) low = candle.low
    if (candle.high > high) high = candle.high
    if (candle.time > lastTime) lastTime = candle.time
  }
  return { low, high, lastTime }
}

function panState(chart: IChartApi): boolean | HandleScrollOptions {
  const current = chart.options().handleScroll ?? true
  return typeof current === 'object' ? { ...current } : current
}

export function createDrawPointerHandlers(ctx: DrawPointerContext): ChartPointerHandlers {
  const { scale, profilePrimitive, boxPrimitive } = ctx

  return {
    // El contrato del puntero sigue en segundos (convención del chart); la
    // escala trabaja en ms, la unidad de las velas y de los dibujos.
    timeAt: (x) => {
      const time = scale.xToTime(x)
      return time === null ? null : toChartTime(time)
    },

    onHover: (point) => {
      if (point === null) {
        ctx.setHovered(null)
        profilePrimitive.setDraft(null)
        boxPrimitive.setDraft(null)
        return
      }
      ctx.setHovered(ctx.candlesBySecondRef.current.get(point.time) ?? null)

      const state = ctx.drawingStateRef.current
      const props = ctx.propsRef.current
      if (props.tool !== 'profile' || state.phase !== 'anchored') {
        profilePrimitive.setDraft(null)
      } else {
        const snapped = snapToCandle(ctx.candlesRef.current, point.time * 1000)
        profilePrimitive.setDraft(snapped === null ? null : { from: state.from, to: snapped })
      }

      const boxState = ctx.boxStateRef.current
      const price = ctx.scale.yToPrice(point.y)
      if (props.tool !== 'box' || boxState.phase !== 'anchored' || price === null) {
        boxPrimitive.setDraft(null)
        return
      }
      boxPrimitive.setDraft({
        geometry: boxGeometry(boxState.corner, { time: point.time * 1000, price }),
        style: props.boxStyle,
      })
    },

    onSelect: (point) => {
      const props = ctx.propsRef.current

      if (props.tool === 'profile') {
        const snapped = snapToCandle(ctx.candlesRef.current, point.time * 1000)
        if (snapped === null) return

        const outcome = nextDrawing(ctx.drawingStateRef.current, { kind: 'click', time: snapped })
        ctx.drawingStateRef.current = outcome.state
        if (outcome.committed === undefined) return

        const { from, to } = outcome.committed
        props.onProfilesChange?.([...props.profiles, { id: nextProfileId(), from, to }])
        props.onToolChange?.(null)
        profilePrimitive.setDraft(null)
        return
      }

      if (props.tool === 'box') {
        const price = ctx.scale.yToPrice(point.y)
        if (price === null) return

        const outcome = nextBoxDrawing(ctx.boxStateRef.current, {
          kind: 'click',
          point: { time: point.time * 1000, price },
        })
        ctx.boxStateRef.current = outcome.state
        const committed = outcome.committed
        if (committed === undefined) return

        // Caja nueva: estilo por defecto vigente, seleccionada y modo desarmado.
        const box: ChartBox = { id: nextBoxId(), ...committed, style: props.boxStyle }
        props.onBoxesChange?.([...props.boxes, box])
        props.onSelectedBoxChange?.(box.id)
        props.onToolChange?.(null)
        boxPrimitive.setDraft(null)
        return
      }

      if (props.tool === 'long' || props.tool === 'short') {
        const price = ctx.scale.yToPrice(point.y)
        const range = visiblePriceRange(ctx.candlesRef.current, ctx.rangeRef.current)
        if (price === null || range === null) return

        const box = createPositionBox({
          kind: props.tool,
          time: point.time * 1000,
          entry: price,
          visibleLow: range.low,
          visibleHigh: range.high,
          lastTime: range.lastTime,
          style: props.boxStyle,
        })
        props.onBoxesChange?.([...props.boxes, box])
        props.onSelectedBoxChange?.(box.id)
        props.onToolChange?.(null)
        ctx.boxPrimitive.setDraft(null)
        return
      }

      // La caja está en la capa `top`: ante un solape manda ella sobre el perfil.
      const boxId = boxPrimitive.hitTest(point.x, point.y)?.externalId ?? null
      if (boxId !== null) {
        props.onSelectedBoxChange?.(boxId)
        props.onSelectedProfileChange?.(null)
        return
      }

      const profileId = profilePrimitive.hitTest(point.x, point.y)?.externalId ?? null
      props.onSelectedProfileChange?.(profileId)
      if (profileId === null) props.onSelectedBoxChange?.(null)
    },

    grabAt: (point) => {
      const props = ctx.propsRef.current
      // Los modos armados crean dibujos nuevos: primero eso, nunca redimensionar.
      if (props.tool !== null) return null

      // Perfil seleccionado: sus tiradores son los extremos del rango.
      const profileId = props.selectedProfileId
      const profile =
        profileId === null || profileId === undefined
          ? undefined
          : props.profiles.find((candidate) => candidate.id === profileId)
      if (profile !== undefined) {
        const rect = ctx.profilePrimitive.rectOf(profile.id)
        const edge = rect === null ? null : profileEdgeAt(rect, point.x, point.y)
        if (edge !== null) {
          const scroll = panState(ctx.chart)
          ctx.chart.applyOptions({ handleScroll: false })

          // D2: dentro de los datos, imán a la vela; en el hueco, tiempo libre.
          const nextAt = (p: typeof point) => {
            const time = snapToCandle(ctx.candlesRef.current, p.time * 1000)
            return time === null ? null : resizeProfile(profile, edge, time)
          }

          return {
            move: (p) => {
              const next = nextAt(p)
              if (next !== null) ctx.profilePrimitive.setDraft({ from: next.from, to: next.to })
            },
            end: (p) => {
              ctx.chart.applyOptions({ handleScroll: scroll })
              ctx.profilePrimitive.setDraft(null)

              const next = nextAt(p)
              const current = ctx.propsRef.current
              if (next === null || current.selectedProfileId !== profile.id) return
              if (!current.profiles.some((candidate) => candidate.id === profile.id)) return
              if (next.from === profile.from && next.to === profile.to) return
              current.onProfilesChange?.(
                current.profiles.map((candidate) =>
                  candidate.id === profile.id ? next : candidate,
                ),
              )
            },
          }
        }
      }

      const id = props.selectedBoxId
      const box = id === null || id === undefined ? undefined : props.boxes.find((b) => b.id === id)
      if (box === undefined) return null

      const rect = ctx.boxPrimitive.rectOf(box.id)
      if (rect === null) return null

      // El tirador de nivel (posiciones) manda sobre los de tiempo.
      const level = ctx.boxPrimitive.levelAt(box.id, point.x, point.y)
      const handle = level === null ? boxHandleAt(rect, point.x, point.y) : null
      if (level === null && handle === null) return null

      // D7: mientras se arrastra no hay paneo; se restaura al soltar.
      const scroll = panState(ctx.chart)
      ctx.chart.applyOptions({ handleScroll: false })

      const nextAt = (p: typeof point): ChartBox | null => {
        const price = ctx.scale.yToPrice(p.y)
        if (price === null) return null
        if (level !== null) return resizePositionLevel(box, level, price)
        return handle === null ? null : resizeBox(box, handle, { time: p.time * 1000, price })
      }

      const draftOf = (next: ChartBox): BoxDraft => ({
        geometry: next,
        style: next.style,
        position: positionLevels(next) ?? undefined,
      })

      return {
        move: (p) => {
          const next = nextAt(p)
          if (next !== null) ctx.boxPrimitive.setDraft(draftOf(next))
        },
        end: (p) => {
          ctx.chart.applyOptions({ handleScroll: scroll })
          ctx.boxPrimitive.setDraft(null)

          const next = nextAt(p)
          const current = ctx.propsRef.current
          // Sin commit si durante el arrastre se deseleccionó (Escape) o se borró.
          if (next === null || current.selectedBoxId !== box.id) return
          if (!current.boxes.some((candidate) => candidate.id === box.id)) return
          const unchanged =
            next.from === box.from &&
            next.to === box.to &&
            next.top === box.top &&
            next.bottom === box.bottom &&
            next.entry === box.entry &&
            next.stop === box.stop &&
            next.target === box.target
          if (unchanged) return
          current.onBoxesChange?.(
            current.boxes.map((candidate) => (candidate.id === box.id ? next : candidate)),
          )
        },
      }
    },
  }
}
