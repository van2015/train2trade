import type { Candle } from '@/domain/candles/candle'
import type { ChartPointerHandlers } from '@/components/utils/chartPointer'
import { toChartTime } from '@/components/utils/chartData'
import type { GapScale } from '@/components/utils/chartTimeScale'
import {
  boxGeometry,
  nextBoxDrawing,
  nextBoxId,
  type BoxDrawingState,
  type BoxStyle,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import {
  nextDrawing,
  nextProfileId,
  snapToCandle,
  type DrawingState,
} from '@/components/utils/profileDrawing'
import type { VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'

/** Props que los handlers leen en cada evento: se refrescan en cada render. */
export interface DrawPointerProps {
  profiles: readonly VolumeProfileSpec[]
  drawing: boolean
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  onDrawingChange?: (drawing: boolean) => void
  boxes: readonly ChartBox[]
  boxStyle: BoxStyle
  boxTool: boolean
  selectedBoxId?: string | null
  onBoxesChange?: (boxes: ChartBox[]) => void
  onBoxToolChange?: (armed: boolean) => void
  onSelectedBoxChange?: (id: string | null) => void
}

interface Ref<T> {
  current: T
}

export interface DrawPointerContext {
  /** Conversión tiempo/precio ↔ px con hueco (D4): la misma que pintan los primitives. */
  scale: GapScale
  profilePrimitive: VolumeProfilePrimitive
  boxPrimitive: BoxDrawingPrimitive
  candlesRef: Ref<readonly Candle[]>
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
      if (!props.drawing || state.phase !== 'anchored') {
        profilePrimitive.setDraft(null)
      } else {
        const snapped = snapToCandle(ctx.candlesRef.current, point.time * 1000)
        profilePrimitive.setDraft(snapped === null ? null : { from: state.from, to: snapped })
      }

      const boxState = ctx.boxStateRef.current
      const price = ctx.scale.yToPrice(point.y)
      if (!props.boxTool || boxState.phase !== 'anchored' || price === null) {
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

      if (props.drawing) {
        const snapped = snapToCandle(ctx.candlesRef.current, point.time * 1000)
        if (snapped === null) return

        const outcome = nextDrawing(ctx.drawingStateRef.current, { kind: 'click', time: snapped })
        ctx.drawingStateRef.current = outcome.state
        if (outcome.committed === undefined) return

        const { from, to } = outcome.committed
        props.onProfilesChange?.([...props.profiles, { id: nextProfileId(), from, to }])
        props.onDrawingChange?.(false)
        profilePrimitive.setDraft(null)
        return
      }

      if (props.boxTool) {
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
        props.onBoxToolChange?.(false)
        boxPrimitive.setDraft(null)
        return
      }

      props.onSelectedBoxChange?.(boxPrimitive.hitTest(point.x, point.y)?.externalId ?? null)
    },
  }
}
