import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import { CHART_COLORS } from '@/components/utils/chartColors'
import { toChartTime } from '@/components/utils/chartData'
import {
  BOX_HANDLE_PX,
  BOX_HIT_TOLERANCE_PX,
  type BoxRect,
} from '@/components/utils/boxCoordinates'
import type { GapScale } from '@/components/utils/chartTimeScale'
import {
  ProfileLineKind,
  ProfileRender,
  VolumeProfileMode,
} from '@/components/utils/volumeProfileData'

/** Contexto de dibujo de fancy-canvas, derivado del renderer de lightweight-charts. */
type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0]

export interface ProfileRect {
  kind: 'rect'
  x: number
  y: number
  width: number
  height: number
  color: string
}

export interface ProfileLineShape {
  kind: 'line'
  x0: number
  x1: number
  y: number
  color: string
  lineWidth: number
  dashed: boolean
}

export type ProfileShape = ProfileRect | ProfileLineShape

/** Conversión datos → px del panel (la aporta el primitive con las APIs del chart). */
export interface ProfileCoordinates {
  /** px de la vela con ese timestamp en ms; `null` si el chart aún no la conoce. */
  timeToX(ms: number): number | null
  /** px vertical de un precio; `null` si la escala de precios no está lista. */
  priceToY(price: number): number | null
  /** Ancho/alto del panel en px (para la caja de dibujo a altura completa). */
  width: number
  height: number
}

/** Caja temporal arrastrada mientras el usuario define un rango. */
export interface ProfileDraft {
  from: number
  to: number
}

/**
 * Geometría pura del perfil: `render` + coordenadas → formas a pintar, en orden
 * (caja → barras → líneas, con el POC encima). Sin canvas ni dependencias del
 * chart, para que los tests asiertan sobre las formas.
 */
/** Conversión que necesita la geometría del perfil (sin tamaño del panel). */
export type TimePriceCoords = Pick<ProfileCoordinates, 'timeToX' | 'priceToY'>

/** Caja px del rango dibujado (`null` si algún extremo no tiene coordenada). */
export function profileRect(render: ProfileRender, coords: TimePriceCoords): BoxRect | null {
  const startX = coords.timeToX(render.from)
  const endX = coords.timeToX(render.to)
  const boxTop = coords.priceToY(render.maxPrice)
  const boxBottom = coords.priceToY(render.minPrice)
  if (startX === null || endX === null || boxTop === null || boxBottom === null) return null

  return {
    x: Math.min(startX, endX),
    y: Math.min(boxTop, boxBottom),
    width: Math.abs(endX - startX),
    height: Math.abs(boxBottom - boxTop),
  }
}

/** Tiradores verticales de los extremos (los mismos que detecta `profileEdgeAt`). */
export function layoutProfileHandles(
  render: ProfileRender,
  coords: TimePriceCoords,
): ProfileShape[] {
  const rect = profileRect(render, coords)
  if (rect === null) return []

  const half = BOX_HANDLE_PX / 2
  return [rect.x, rect.x + rect.width].map((x) => ({
    kind: 'rect' as const,
    x: x - half,
    y: rect.y,
    width: BOX_HANDLE_PX,
    height: rect.height,
    color: CHART_COLORS.boxSelection,
  }))
}

export function layoutProfile(render: ProfileRender, coords: ProfileCoordinates): ProfileShape[] {
  const rect = profileRect(render, coords)
  if (rect === null) return []

  const boxX = rect.x
  const boxWidth = rect.width
  const boxTop = rect.y
  const boxBottom = rect.y + rect.height
  const shapes: ProfileShape[] = []

  if (render.showBox) {
    shapes.push({
      kind: 'rect',
      x: boxX,
      y: boxTop,
      width: boxWidth,
      height: boxBottom - boxTop,
      color: CHART_COLORS.vpBox,
    })
  }

  for (const bar of render.bars) {
    const barTop = coords.priceToY(bar.priceTo)
    const barBottom = coords.priceToY(bar.priceFrom)
    if (barTop === null || barBottom === null || barBottom <= barTop) continue

    const barWidth = (bar.weight * render.widthPct * boxWidth) / 100
    const x = render.placement === 'left' ? boxX : boxX + boxWidth - barWidth
    const height = barBottom - barTop

    if (render.mode === 'updown' && bar.upShare > 0 && bar.upShare < 1) {
      const upWidth = barWidth * bar.upShare
      shapes.push({ kind: 'rect', x, y: barTop, width: upWidth, height, color: CHART_COLORS.vpUp })
      shapes.push({
        kind: 'rect',
        x: x + upWidth,
        y: barTop,
        width: barWidth - upWidth,
        height,
        color: CHART_COLORS.vpDown,
      })
    } else {
      shapes.push({
        kind: 'rect',
        x,
        y: barTop,
        width: barWidth,
        height,
        color: barColor(render.mode, bar.upShare),
      })
    }
  }

  for (const line of render.lines) {
    const y = coords.priceToY(line.price)
    if (y === null) continue
    shapes.push({
      kind: 'line',
      x0: boxX,
      x1: boxX + boxWidth,
      y,
      color: lineColor(line.kind),
      lineWidth: line.kind === 'poc' ? 2 : 1,
      dashed: line.kind !== 'poc',
    })
  }

  return shapes
}

/** Caja de previsualización (altura completa del panel) mientras se arrastra el rango. */
export function layoutDraft(draft: ProfileDraft, coords: ProfileCoordinates): ProfileShape[] {
  const startX = coords.timeToX(draft.from)
  const endX = coords.timeToX(draft.to)
  if (startX === null || endX === null) return []

  return [
    {
      kind: 'rect',
      x: Math.min(startX, endX),
      y: 0,
      width: Math.abs(endX - startX),
      height: coords.height,
      color: CHART_COLORS.vpDraft,
    },
  ]
}

function barColor(mode: VolumeProfileMode, upShare: number): string {
  if (mode === 'delta') {
    if (upShare > 0.5) return CHART_COLORS.vpUp
    if (upShare < 0.5) return CHART_COLORS.vpDown
    return CHART_COLORS.vpTotal
  }
  if (mode === 'updown') return upShare > 0 ? CHART_COLORS.vpUp : CHART_COLORS.vpDown
  return CHART_COLORS.vpTotal
}

function lineColor(kind: ProfileLineKind): string {
  if (kind === 'poc') return CHART_COLORS.vpPoc
  if (kind === 'vah') return CHART_COLORS.vpVah
  return CHART_COLORS.vpVal
}

function paint(context: CanvasRenderingContext2D, shapes: readonly ProfileShape[]): void {
  for (const shape of shapes) {
    if (shape.kind === 'rect') {
      context.fillStyle = shape.color
      context.fillRect(shape.x, shape.y, shape.width, shape.height)
      continue
    }
    context.strokeStyle = shape.color
    context.lineWidth = shape.lineWidth
    context.setLineDash(shape.dashed ? [4, 4] : [])
    context.beginPath()
    context.moveTo(shape.x0, shape.y)
    context.lineTo(shape.x1, shape.y)
    context.stroke()
  }
  context.setLineDash([])
}

/**
 * Primitive de lightweight-charts que pinta un Fixed Range Volume Profile (y la
 * caja de previsualización mientras se dibuja) sobre el panel de velas. La
 * geometría pura vive en `layoutProfile`/`layoutDraft`; la clase aporta el ciclo
 * de vida (`attached`/`detached`), la conversión datos → px en cada redibujado
 * y el estado (`setRenders`/`setDraft`).
 */
export class VolumeProfilePrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType> | null = null
  private requestUpdate: (() => void) | null = null
  private renders: readonly ProfileRender[] = []
  private draft: ProfileDraft | null = null
  private scale: GapScale | null = null
  private selectedId: string | null = null
  private readonly paneView: IPrimitivePaneView
  private readonly paneRenderer: IPrimitivePaneRenderer

  constructor() {
    this.paneRenderer = { draw: (target) => this.draw(target) }
    this.paneView = {
      renderer: () => (this.renders.length > 0 || this.draft !== null ? this.paneRenderer : null),
    }
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart
    this.series = param.series
    this.requestUpdate = param.requestUpdate
  }

  detached(): void {
    this.chart = null
    this.series = null
    this.requestUpdate = null
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.paneView]
  }

  /** Cambia los perfiles dibujados (lista completa) y pide redibujo. */
  setRenders(renders: readonly ProfileRender[]): void {
    this.renders = renders
    this.requestUpdate?.()
  }

  /**
   * Escala con hueco (plan `drawings-resize-plan.md`, D4): la misma que usa el
   * puntero, de modo que un rango que termina fuera de datos se pinta igual que
   * se selecciona. Sin escala se usan los canales del chart adjunto.
   */
  setScale(scale: GapScale): void {
    this.scale = scale
    this.requestUpdate?.()
  }

  /** Marca el perfil seleccionado (`null` = ninguno). */
  setSelected(id: string | null): void {
    this.selectedId = id
    this.requestUpdate?.()
  }

  /** Caja px del perfil (`null` si el chart no la conoce): dan sus tiradores. */
  rectOf(id: string): BoxRect | null {
    const render = this.renders.find((candidate) => candidate.id === id)
    if (render === undefined) return null
    const coords = this.conversion()
    return coords === null ? null : profileRect(render, coords)
  }

  /** Perfil bajo el puntero (`null` si no hay ninguno); lo último pintado gana. */
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    const coords = this.conversion()
    if (coords === null) return null

    for (let index = this.renders.length - 1; index >= 0; index -= 1) {
      const render = this.renders[index]
      if (render === undefined) continue
      const rect = profileRect(render, coords)
      if (rect === null) continue
      const tolerance = BOX_HIT_TOLERANCE_PX
      const inside =
        x >= rect.x - tolerance &&
        x <= rect.x + rect.width + tolerance &&
        y >= rect.y - tolerance &&
        y <= rect.y + rect.height + tolerance
      if (inside) {
        return {
          externalId: render.id,
          zOrder: 'normal',
          cursorStyle: 'pointer',
          hitTestPriority: 0,
        }
      }
    }
    return null
  }

  /** Cambia la caja de previsualización del rango en curso (`null` = ocultarla). */
  setDraft(draft: ProfileDraft | null): void {
    this.draft = draft
    this.requestUpdate?.()
  }

  private draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const coords = this.coordinates(mediaSize.width, mediaSize.height)
      if (coords === null) return

      const shapes: ProfileShape[] = []
      for (const render of this.renders) shapes.push(...layoutProfile(render, coords))
      if (this.draft !== null) shapes.push(...layoutDraft(this.draft, coords))
      const selected = this.renders.find((render) => render.id === this.selectedId)
      if (selected !== undefined) shapes.push(...layoutProfileHandles(selected, coords))
      paint(context, shapes)
    })
  }

  /** Conversión datos → px con las APIs del chart adjunto (`null` sin adjuntar). */
  private conversion(): TimePriceCoords | null {
    const chart = this.chart
    const series = this.series
    if (chart === null || series === null) return null

    const scale = this.scale

    return {
      timeToX: (ms) => {
        if (scale !== null) return scale.timeToX(ms)
        const coordinate = chart.timeScale().timeToCoordinate(toChartTime(ms))
        return coordinate === null ? null : Number(coordinate)
      },
      priceToY: (price) => {
        if (scale !== null) return scale.priceToY(price)
        const coordinate = series.priceToCoordinate(price)
        return coordinate === null ? null : Number(coordinate)
      },
    }
  }

  private coordinates(width: number, height: number): ProfileCoordinates | null {
    const base = this.conversion()
    return base === null ? null : { ...base, width, height }
  }
}
