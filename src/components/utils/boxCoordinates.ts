import { positionLevels, type BoxLevelHandle } from '@/domain/drawings/positionBox'
import type { BoxGeometry, BoxHandle, ChartBox } from '@/components/utils/boxDrawing'

/**
 * Conversión de las cajas a **px**: rectángulos, tiradores e hit test con
 * tolerancia, sobre la `BoxCoordinates` que aporta el caller (la misma que usa
 * el primitive para pintar). Todo en coordenadas de pantalla — el modelo puro
 * (geometría en tiempo/precio, máquina de dos clics, ids) vive en
 * `boxDrawing.ts`.
 */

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

/** Lado (px) del tirador de un nivel. */
export const BOX_LEVEL_HANDLE_PX = 10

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
