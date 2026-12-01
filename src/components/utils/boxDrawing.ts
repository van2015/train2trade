/**
 * Modelo y máquina de las cajas dibujadas sobre el gráfico (estilo
 * herramienta de rectángulo de TradingView): geometría de dos esquinas, estilo
 * por caja, máquina de dos clics e ids.
 *
 * Todo es puro (sin React, sin lightweight-charts) y en tiempo/precio: la
 * conversión datos → px (rectángulos, tiradores e hit test) vive en
 * `boxCoordinates.ts`. Las **reglas de precio** de las posiciones
 * (entrada/stop/target) viven en `domain/drawings/positionBox`; aquí queda el
 * envoltorio de dibujo (`createPositionBox`).
 */

import {
  positionFromClick,
  type PositionClick,
  type PositionSide,
} from '@/domain/drawings/positionBox'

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

/** Borde de una caja sobre el que se puede tirar para redimensionarla. */
export type BoxHandle =
  'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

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
export type BoxKind = 'box' | PositionSide

/**
 * Caja de posición creada: la regla (stop al extremo visible + target 1:1)
 * vive en `domain/drawings/positionBox`; aquí solo se envuelve con el id y el
 * estilo que aporta la capa de dibujo.
 */
export function createPositionBox(click: PositionClick & { style: BoxStyle }): ChartBox {
  const { style, ...draft } = click
  return { ...positionFromClick(draft), id: nextBoxId(), style }
}
