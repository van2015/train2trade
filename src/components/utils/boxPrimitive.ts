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
import type { GapScale } from '@/components/utils/chartTimeScale'
import { type BoxGeometry, type BoxStyle, type ChartBox } from '@/components/utils/boxDrawing'
import {
  BOX_HANDLE_PX,
  BOX_LEVEL_HANDLE_PX,
  boxAt,
  boxRect,
  handleCenters,
  levelAtY,
  levelCenters,
  type BoxCoordinates,
  type BoxRect,
  type BoxTarget,
} from '@/components/utils/boxCoordinates'
import {
  positionLevels,
  type BoxLevelHandle,
  type PositionLevels,
} from '@/domain/drawings/positionBox'

/** Contexto de dibujo de fancy-canvas, derivado del renderer de lightweight-charts. */
type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0]

export interface BoxFillShape {
  kind: 'fill'
  rect: BoxRect
  color: string
}

export interface BoxStrokeShape {
  kind: 'stroke'
  rect: BoxRect
  color: string
  lineWidth: number
  /** Solo la previsualización: trazo discontinuo para no confundirse con una caja colocada. */
  dashed?: boolean
}

/** Línea horizontal: los niveles (entrada/stop/target) de una posición. */
export interface BoxLineShape {
  kind: 'line'
  x0: number
  x1: number
  y: number
  color: string
  lineWidth: number
  dashed?: boolean
}

export type BoxShape = BoxFillShape | BoxStrokeShape | BoxLineShape

/** Separación (px) del marco de selección respecto del borde de la caja. */
const SELECTION_OFFSET_PX = 2

/** Opacidad de las zonas de beneficio/pérdida (la del relleno por defecto). */
const ZONE_OPACITY = 0.15

/** Niveles: entrada neutra, stop rojo, objetivo verde (D11). */
const LEVEL_COLORS: Record<BoxLevelHandle, string> = {
  entry: CHART_COLORS.boxSelection,
  stop: CHART_COLORS.down,
  target: CHART_COLORS.up,
}

/** Caja en curso (esquinas + estilo de las nuevas) mientras se define con los dos clics. */
export interface BoxDraft {
  geometry: BoxGeometry
  style: BoxStyle
  /** Presente ⇒ la previsualización es de una posición (zonas + niveles). */
  position?: PositionLevels
}

/**
 * Color hex → `rgba` con la opacidad dada (soporta `#rgb` y `#rrggbb`; un
 * valor no interpretable se devuelve tal cual para no romper el pintado).
 */
export function withAlpha(hex: string, opacity: number): string {
  const raw = hex.startsWith('#') ? hex.slice(1) : hex
  const value = raw.length === 3 ? [...raw].map((digit) => digit + digit).join('') : raw
  if (!/^[0-9a-f]{6}$/i.test(value)) return hex

  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${opacity})`
}

/** Interior + contorno de una caja, en ese orden. */
export function layoutBox(box: ChartBox, coords: BoxCoordinates): BoxShape[] {
  const rect = boxRect(box, coords)
  if (rect === null) return []

  return [
    { kind: 'fill', rect, color: withAlpha(box.style.fill, box.style.fillOpacity) },
    {
      kind: 'stroke',
      rect,
      color: withAlpha(box.style.stroke, box.style.strokeOpacity),
      lineWidth: 1,
    },
  ]
}

/**
 * Caja de posición: zonas de beneficio/pérdida, contorno y las tres líneas de
 * nivel. La orientación sale de los precios, así que sirve igual para long y
 * short (D11); sin coordenadas no hay nada que pintar.
 */
export function layoutPosition(box: ChartBox, coords: BoxCoordinates): BoxShape[] {
  const rect = boxRect(box, coords)
  const levels = positionLevels(box)
  if (rect === null || levels === null) return []

  const yEntry = coords.priceToY(levels.entry)
  const yStop = coords.priceToY(levels.stop)
  const yTarget = coords.priceToY(levels.target)
  if (yEntry === null || yStop === null || yTarget === null) return []

  const profit = { y: Math.min(yEntry, yTarget), height: Math.abs(yEntry - yTarget) }
  const loss = { y: Math.min(yEntry, yStop), height: Math.abs(yEntry - yStop) }

  const shapes: BoxShape[] = [
    {
      kind: 'fill',
      rect: { x: rect.x, width: rect.width, ...profit },
      color: withAlpha(CHART_COLORS.up, ZONE_OPACITY),
    },
    {
      kind: 'fill',
      rect: { x: rect.x, width: rect.width, ...loss },
      color: withAlpha(CHART_COLORS.down, ZONE_OPACITY),
    },
    {
      kind: 'stroke',
      rect,
      color: withAlpha(box.style.stroke, box.style.strokeOpacity),
      lineWidth: 1,
    },
  ]

  const lines: [BoxLevelHandle, number][] = [
    ['entry', yEntry],
    ['stop', yStop],
    ['target', yTarget],
  ]
  for (const [level, y] of lines) {
    shapes.push({
      kind: 'line',
      x0: rect.x,
      x1: rect.x + rect.width,
      y,
      color: LEVEL_COLORS[level],
      lineWidth: 1,
    })
  }
  return shapes
}

/** Previsualización de la caja en curso: mismo estilo, contorno discontinuo. */
export function layoutDraft(draft: BoxDraft, coords: BoxCoordinates): BoxShape[] {
  if (draft.position !== undefined) {
    return layoutPosition(
      { id: 'draft', ...draft.geometry, style: draft.style, ...draft.position },
      coords,
    )
  }
  return layoutBox({ id: 'draft', ...draft.geometry, style: draft.style }, coords).map((shape) =>
    shape.kind === 'stroke' ? { ...shape, dashed: true } : shape,
  )
}

/** Marco de selección: contorno de acento un poco más grande que la caja. */
export function layoutSelection(box: ChartBox, coords: BoxCoordinates): BoxShape[] {
  const rect = boxRect(box, coords)
  if (rect === null) return []

  return [
    {
      kind: 'stroke',
      rect: {
        x: rect.x - SELECTION_OFFSET_PX,
        y: rect.y - SELECTION_OFFSET_PX,
        width: rect.width + 2 * SELECTION_OFFSET_PX,
        height: rect.height + 2 * SELECTION_OFFSET_PX,
      },
      color: CHART_COLORS.boxSelection,
      lineWidth: 1,
    },
  ]
}

/** Tiradores de redimensionado de la caja seleccionada (relleno + contorno). */
export function layoutHandles(rect: BoxRect, onlyEdges = false): BoxShape[] {
  const half = BOX_HANDLE_PX / 2
  const shapes: BoxShape[] = []
  for (const { handle, x, y } of handleCenters(rect)) {
    if (onlyEdges && handle !== 'left' && handle !== 'right') continue
    const handleRect = {
      x: x - half,
      y: y - half,
      width: BOX_HANDLE_PX,
      height: BOX_HANDLE_PX,
    }
    shapes.push({ kind: 'fill', rect: handleRect, color: CHART_COLORS.background })
    shapes.push({
      kind: 'stroke',
      rect: handleRect,
      color: CHART_COLORS.boxSelection,
      lineWidth: 1,
    })
  }
  return shapes
}

/** Marcadores de los niveles de una posición, centrados en la caja. */
export function layoutLevelHandles(
  box: ChartBox,
  coords: BoxCoordinates,
  rect: BoxRect,
): BoxShape[] {
  const x = rect.x + rect.width / 2
  const half = BOX_LEVEL_HANDLE_PX / 2
  return levelCenters(box, coords).map(({ level, y }) => ({
    kind: 'fill' as const,
    rect: { x: x - half, y: y - half, width: BOX_LEVEL_HANDLE_PX, height: BOX_LEVEL_HANDLE_PX },
    color: LEVEL_COLORS[level],
  }))
}

function paint(context: CanvasRenderingContext2D, shapes: readonly BoxShape[]): void {
  for (const shape of shapes) {
    if (shape.kind === 'fill') {
      context.fillStyle = shape.color
      context.fillRect(shape.rect.x, shape.rect.y, shape.rect.width, shape.rect.height)
      continue
    }
    context.strokeStyle = shape.color
    context.lineWidth = shape.lineWidth
    context.setLineDash(shape.dashed === true ? [4, 4] : [])
    if (shape.kind === 'line') {
      context.beginPath()
      context.moveTo(shape.x0, shape.y)
      context.lineTo(shape.x1, shape.y)
      context.stroke()
      continue
    }
    context.strokeRect(shape.rect.x, shape.rect.y, shape.rect.width, shape.rect.height)
  }
  context.setLineDash([])
}

/**
 * Primitive de lightweight-charts que pinta las **cajas dibujadas** sobre el
 * panel de velas, en la capa `top` (encima de series e indicadores), con la
 * caja en curso, el marco de selección y el **hit test** oficial (`hitTest`)
 * para seleccionarlas con un clic.
 *
 * La geometría pura vive en `boxDrawing.ts` y el pintado en `layoutBox` y
 * compañía; la clase aporta el ciclo de vida, la conversión datos → px en cada
 * redibujado y el estado (`setBoxes`/`setDraft`/`setSelected`).
 */
export class BoxDrawingPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType> | null = null
  private requestUpdate: (() => void) | null = null
  private boxes: readonly ChartBox[] = []
  private draft: BoxDraft | null = null
  private selectedId: string | null = null
  private scale: GapScale | null = null
  private readonly paneView: IPrimitivePaneView
  private readonly paneRenderer: IPrimitivePaneRenderer

  constructor() {
    this.paneRenderer = { draw: (target) => this.draw(target) }
    this.paneView = {
      renderer: () => (this.boxes.length > 0 || this.draft !== null ? this.paneRenderer : null),
      zOrder: () => 'top',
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

  /** Cambia las cajas dibujadas (lista completa) y pide redibujo. */
  setBoxes(boxes: readonly ChartBox[]): void {
    this.boxes = boxes
    this.requestUpdate?.()
  }

  /** Cambia la caja en curso (`null` = ocultarla). */
  setDraft(draft: BoxDraft | null): void {
    this.draft = draft
    this.requestUpdate?.()
  }

  /**
   * Escala con hueco (plan `drawings-resize-plan.md`, D4): la misma que usa el
   * puntero, de modo que pintar y seleccionar resuelven lo mismo — también
   * fuera de los datos. Sin escala se usan los canales del chart adjunto.
   */
  setScale(scale: GapScale): void {
    this.scale = scale
    this.requestUpdate?.()
  }

  /** Marca la caja seleccionada (`null` = ninguna). */
  setSelected(id: string | null): void {
    this.selectedId = id
    this.requestUpdate?.()
  }

  /** Rectángulo px de una caja (`null` si el chart no la conoce): dan los tiradores. */
  rectOf(id: string): BoxRect | null {
    const box = this.boxes.find((candidate) => candidate.id === id)
    if (box === undefined) return null
    const coordinates = this.coordinates()
    return coordinates === null ? null : boxRect(box, coordinates)
  }

  /** Niveles de una posición (`null` si no es posición o no la conoce). */
  levelsOf(id: string): PositionLevels | null {
    const box = this.boxes.find((candidate) => candidate.id === id)
    return box === undefined ? null : positionLevels(box)
  }

  /** Tirador de nivel bajo el punto (`null` si no aplica): `x` confinado a la caja. */
  levelAt(id: string, x: number, y: number): BoxLevelHandle | null {
    const box = this.boxes.find((candidate) => candidate.id === id)
    if (box === undefined || positionLevels(box) === null) return null

    const coordinates = this.coordinates()
    if (coordinates === null) return null
    const rect = boxRect(box, coordinates)
    if (rect === null) return null

    const tolerance = BOX_LEVEL_HANDLE_PX / 2
    if (x < rect.x - tolerance || x > rect.x + rect.width + tolerance) return null
    return levelAtY(box, coordinates, y)
  }

  /** Id de la caja bajo el puntero (`null` si no hay ninguna); con cursor de mano. */
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    const coordinates = this.coordinates()
    if (coordinates === null) return null

    const targets: BoxTarget[] = []
    for (const box of this.boxes) {
      const rect = boxRect(box, coordinates)
      if (rect !== null) targets.push({ id: box.id, rect })
    }
    const id = boxAt(targets, x, y)
    if (id === null) return null

    return { externalId: id, zOrder: 'top', cursorStyle: 'pointer', hitTestPriority: 0 }
  }

  private draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context }) => {
      const coords = this.coordinates()
      if (coords === null) return

      const shapes: BoxShape[] = []
      for (const box of this.boxes) {
        const isPosition = positionLevels(box) !== null
        shapes.push(...(isPosition ? layoutPosition(box, coords) : layoutBox(box, coords)))
      }
      if (this.draft !== null) shapes.push(...layoutDraft(this.draft, coords))
      const selected = this.boxes.find((box) => box.id === this.selectedId)
      if (selected !== undefined) {
        shapes.push(...layoutSelection(selected, coords))
        const rect = boxRect(selected, coords)
        if (rect !== null) {
          const selectedIsPosition = positionLevels(selected) !== null
          shapes.push(...layoutHandles(rect, selectedIsPosition))
          if (selectedIsPosition) shapes.push(...layoutLevelHandles(selected, coords, rect))
        }
      }
      paint(context, shapes)
    })
  }

  /** Conversión datos → px con las APIs del chart adjunto (`null` sin adjuntar). */
  private coordinates(): BoxCoordinates | null {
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
}
