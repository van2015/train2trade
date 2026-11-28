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
