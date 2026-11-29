/**
 * Modelo y máquina de las cajas dibujadas sobre el gráfico (estilo
 * herramienta de rectángulo de TradingView): geometría de dos esquinas,
 * estilo por caja, máquina de dos clics e hit test para seleccionar.
 *
 * Todo es puro (sin React, sin lightweight-charts): la conversión datos → px
 * la aporta el llamador vía `BoxCoordinates`, la misma que usa para pintar.
 */

/** Esquina de una caja: tiempo (ms) y precio bajo el puntero. */
export interface BoxCorner {
  time: number
  price: number
}

/** Geometría de caja normalizada: `from <= to` y `top >= bottom`. */
export interface BoxGeometry {
  /** Apertura (ms) de la esquina izquierda. */
  from: number
  /** Apertura (ms) de la esquina derecha. */
  to: number
  /** Precio superior. */
  top: number
  /** Precio inferior. */
  bottom: number
}

/** Estilo de una caja: color y opacidad independientes para interior y contorno. */
export interface BoxStyle {
  /** Color hex del interior (`#rrggbb`). */
  fill: string
  /** Opacidad del interior, 0–1. */
  fillOpacity: number
  /** Color hex del contorno (`#rrggbb`). */
  stroke: string
  /** Opacidad del contorno, 0–1. */
  strokeOpacity: number
}

/** Caja dibujada: geometría + identidad + estilo propio. */
export interface ChartBox extends BoxGeometry {
  id: string
  style: BoxStyle
  /** Ausente ⇒ caja normal de dos clics (el blob v1 no lo traía, D8). */
  kind?: BoxKind
  /** Solo en posiciones: los tres precios que la definen (D2). */
  entry?: number
  stop?: number
  target?: number
}

/** Estilo de las cajas nuevas (azul TV, interior al 15 %). */
export const DEFAULT_BOX_STYLE: BoxStyle = {
  fill: '#2962ff',
  fillOpacity: 0.15,
  stroke: '#2962ff',
  strokeOpacity: 1,
}

/** Conversión datos → px; la misma que usa el primitive para pintar. */
export interface BoxCoordinates {
  /** px horizontal de un timestamp (ms); `null` si el chart aún no lo conoce. */
  timeToX(ms: number): number | null
  /** px vertical de un precio; `null` si la escala de precios no está lista. */
  priceToY(price: number): number | null
}

/** Rectángulo en px del panel. */
export interface BoxRect {
  x: number
  y: number
  width: number
  height: number
}

/** Tolerancia (px) alrededor de la caja para elegirla con el puntero. */
export const BOX_HIT_TOLERANCE_PX = 6

/**
 * Geometría normalizada entre dos esquinas (el cierre acepta las esquinas en
 * cualquier orden, igual que el rango del FRVP).
 */
export function boxGeometry(a: BoxCorner, b: BoxCorner): BoxGeometry {
  return {
    from: Math.min(a.time, b.time),
    to: Math.max(a.time, b.time),
    top: Math.max(a.price, b.price),
    bottom: Math.min(a.price, b.price),
  }
}

/** Estado del modo "añadir caja": sin ancla, o con la primera esquina fijada. */
export type BoxDrawingState = { phase: 'idle' } | { phase: 'anchored'; corner: BoxCorner }

export type BoxDrawingEvent = { kind: 'click'; point: BoxCorner } | { kind: 'cancel' }

export interface BoxDrawingOutcome {
  state: BoxDrawingState
  /** Caja cerrada al producirse el segundo clic. */
  committed?: BoxGeometry
}

/**
 * Máquina del modo "añadir caja": el primer clic ancla una esquina y el
 * segundo cierra la opuesta (normalizada). `cancel` (Escape o el botón del
 * panel) vuelve a `idle`.
 */
export function nextBoxDrawing(state: BoxDrawingState, event: BoxDrawingEvent): BoxDrawingOutcome {
  if (event.kind === 'cancel') return { state: { phase: 'idle' } }
  if (state.phase === 'idle') return { state: { phase: 'anchored', corner: event.point } }

  return { state: { phase: 'idle' }, committed: boxGeometry(state.corner, event.point) }
}

let boxSequence = 0

/** Id de caja único de la sesión (evita `crypto.randomUUID` en jsdom). */
export function nextBoxId(): string {
  boxSequence += 1
  return `box${boxSequence}`
}

/**
 * Adelanta el contador por encima de los ids restaurados del storage: una
 * `box3` vieja no puede colisionar con la `box3` de esta sesión. Solo sube:
 * bajar reutilizaría un id ya entregado.
 */
export function syncBoxSequence(ids: readonly string[]): void {
  boxSequence = Math.max(boxSequence, ...ids.map(boxNumber).filter((number) => number > 0))
}

/** Sufijo numérico de un id `box<n>`; `0` si no sigue el patrón. */
function boxNumber(id: string): number {
  if (!id.startsWith('box')) return 0
  const suffix = id.slice('box'.length)
  return /^\d+$/.test(suffix) ? Number(suffix) : 0
}

/** Rectángulo en px de una caja; `null` si el chart no conoce sus esquinas. */
export function boxRect(geometry: BoxGeometry, coords: BoxCoordinates): BoxRect | null {
  const x0 = coords.timeToX(geometry.from)
  const x1 = coords.timeToX(geometry.to)
  const y0 = coords.priceToY(geometry.top)
  const y1 = coords.priceToY(geometry.bottom)
  if (x0 === null || x1 === null || y0 === null || y1 === null) return null

  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  }
}

export interface BoxTarget {
  id: string
  rect: BoxRect
}

/**
 * Id de la caja bajo `(x, y)` con tolerancia (interior incluido); `null` si no
 * hay ninguna. Se recorre **al revés**: lo último pintado es lo que está
 * encima, como en cualquier capa de dibujo.
 */
export function boxAt(
  targets: readonly BoxTarget[],
  x: number,
  y: number,
  tolerance: number = BOX_HIT_TOLERANCE_PX,
): string | null {
  for (let index = targets.length - 1; index >= 0; index -= 1) {
    const target = targets[index]
    if (target === undefined) continue
    const { rect } = target
    const inside =
      x >= rect.x - tolerance &&
      x <= rect.x + rect.width + tolerance &&
      y >= rect.y - tolerance &&
      y <= rect.y + rect.height + tolerance
    if (inside) return target.id
  }
  return null
}

/** Borde de una caja sobre el que se puede tirar para redimensionarla. */
export type BoxHandle =
  'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** Lado (px) de un tirador: tamaño fijo, no depende de la escala (D5). */
export const BOX_HANDLE_PX = 8

/** Centro (px) de los ocho tiradores: primero las esquinas, luego los bordes. */
export function handleCenters(rect: BoxRect): { handle: BoxHandle; x: number; y: number }[] {
  const right = rect.x + rect.width
  const bottom = rect.y + rect.height
  const midX = rect.x + rect.width / 2
  const midY = rect.y + rect.height / 2

  return [
    { handle: 'top-left', x: rect.x, y: rect.y },
    { handle: 'top-right', x: right, y: rect.y },
    { handle: 'bottom-right', x: right, y: bottom },
    { handle: 'bottom-left', x: rect.x, y: bottom },
    { handle: 'top', x: midX, y: rect.y },
    { handle: 'right', x: right, y: midY },
    { handle: 'bottom', x: midX, y: bottom },
    { handle: 'left', x: rect.x, y: midY },
  ]
}

/**
 * Tirador bajo el punto (`null` si no hay ninguno): cuadrado de
 * `BOX_HANDLE_PX` centrado en cada tirador; con cajas pequeñas ganan las
 * esquinas, que son la acción más específica.
 */
export function boxHandleAt(
  rect: BoxRect,
  x: number,
  y: number,
  size: number = BOX_HANDLE_PX,
): BoxHandle | null {
  const half = size / 2
  for (const { handle, x: handleX, y: handleY } of handleCenters(rect)) {
    if (Math.abs(x - handleX) <= half && Math.abs(y - handleY) <= half) return handle
  }
  return null
}

/**
 * Mueve solo los bordes que toca el tirador y re-normaliza la geometría
 * (`from <= to`, `top >= bottom`): cruzar el borde opuesto es válido.
 */
export function resizeBox(box: ChartBox, handle: BoxHandle, point: BoxCorner): ChartBox {
  const from = handle.includes('left') ? point.time : box.from
  const to = handle.includes('right') ? point.time : box.to
  const top = handle.includes('top') ? point.price : box.top
  const bottom = handle.includes('bottom') ? point.price : box.bottom

  return { ...box, ...boxGeometry({ time: from, price: top }, { time: to, price: bottom }) }
}

/** Tipo de caja: normal (dos clics) o de posición (un clic + niveles). */
export type BoxKind = 'box' | 'long' | 'short'

/** Los tres precios que definen una posición (D2). */
export interface PositionLevels {
  entry: number
  stop: number
  target: number
}

/** Tirador de precio de una posición. */
export type BoxLevelHandle = keyof PositionLevels

/** Lado (px) del tirador de un nivel. */
export const BOX_LEVEL_HANDLE_PX = 10

/** Parámetros del clic que crea una posición (D4/D5). */
export interface PositionClick {
  kind: 'long' | 'short'
  /** Instante del clic (ms): `from` de la caja. */
  time: number
  /** Precio bajo el puntero: la entrada. */
  entry: number
  /** `min(low)` de las velas visibles (D5). */
  visibleLow: number
  /** `max(high)` de las velas visibles (D5). */
  visibleHigh: number
  /** `to` por defecto: última vela visible. */
  lastTime: number
  style: BoxStyle
}

/** Último recurso del stop cuando el rango visible no da distancia (1 %). */
const STOP_FALLBACK_FRACTION = 0.01

/** Deriva el rectángulo desde los niveles: única fuente de `top`/`bottom` (D7). */
function withLevelGeometry(levels: PositionLevels): Pick<ChartBox, 'top' | 'bottom'> {
  return {
    top: Math.max(levels.entry, levels.stop, levels.target),
    bottom: Math.min(levels.entry, levels.stop, levels.target),
  }
}

/**
 * Crea una posición con **un clic** (D4): la entrada es el precio del puntero,
 * el stop va al extremo visible limitado al lado correcto (D5) y el target es
 * su espejo a ratio 1:1 (D9, solo al crear).
 */
export function positionFromClick(click: PositionClick): ChartBox {
  const { kind, time, entry, visibleLow, visibleHigh, lastTime, style } = click
  const span = Math.max(visibleHigh - visibleLow, entry * STOP_FALLBACK_FRACTION)
  // Si el extremo visible está del lado bueno se usa; si no, se recorre `span`.
  const stop =
    kind === 'long'
      ? visibleLow < entry
        ? visibleLow
        : entry - span
      : visibleHigh > entry
        ? visibleHigh
        : entry + span
  const target = 2 * entry - stop
  const levels: PositionLevels = { entry, stop, target }

  return {
    id: nextBoxId(),
    kind,
    from: Math.min(time, lastTime),
    to: Math.max(time, lastTime),
    ...withLevelGeometry(levels),
    ...levels,
    style,
  }
}

/** Aplica niveles y rederiva el rectángulo (D7: creación y tiradores pasan por aquí). */
export function positionWithLevels(box: ChartBox, levels: PositionLevels): ChartBox {
  return { ...box, ...levels, ...withLevelGeometry(levels) }
}

/** Niveles de una posición; `null` si la caja no los tiene (caja normal). */
export function positionLevels(box: ChartBox): PositionLevels | null {
  const { entry, stop, target } = box
  if (entry === undefined || stop === undefined || target === undefined) return null
  return { entry, stop, target }
}

/** Centro (px) de cada tirador de precio de una posición. */
export interface LevelCenter {
  level: BoxLevelHandle
  price: number
  y: number
}

export function levelCenters(box: ChartBox, coords: BoxCoordinates): LevelCenter[] {
  const levels = positionLevels(box)
  if (levels === null) return []

  const centers: LevelCenter[] = []
  for (const level of ['entry', 'stop', 'target'] as const) {
    const y = coords.priceToY(levels[level])
    if (y !== null) centers.push({ level, price: levels[level], y })
  }
  return centers
}

/** Nivel bajo el punto (solo el eje y: la línea es horizontal); gana el más cercano. */
export function levelAtY(
  box: ChartBox,
  coords: BoxCoordinates,
  y: number,
  tolerance: number = BOX_LEVEL_HANDLE_PX / 2,
): BoxLevelHandle | null {
  let best: { level: BoxLevelHandle; distance: number } | null = null
  for (const center of levelCenters(box, coords)) {
    const distance = Math.abs(y - center.y)
    if (distance <= tolerance && (best === null || distance < best.distance)) {
      best = { level: center.level, distance }
    }
  }
  return best?.level ?? null
}

/**
 * Ratio riesgo/beneficio de una posición (1:1 ⇒ `1`); `null` si no es una
 * posición o el stop queda pegado a la entrada (riesgo 0).
 */
export function riskRewardRatio(box: ChartBox): number | null {
  const levels = positionLevels(box)
  if (levels === null) return null

  const risk = Math.abs(levels.entry - levels.stop)
  const reward = Math.abs(levels.target - levels.entry)
  return risk > 0 ? reward / risk : null
}

/** Mueve un solo nivel (sin la regla 1:1, que es solo del clic, D9). */
export function resizePositionLevel(box: ChartBox, level: BoxLevelHandle, price: number): ChartBox {
  const levels = positionLevels(box)
  if (levels === null) return box

  const next: PositionLevels =
    level === 'entry'
      ? { ...levels, entry: price }
      : level === 'stop'
        ? { ...levels, stop: price }
        : { ...levels, target: price }
  return positionWithLevels(box, next)
}
