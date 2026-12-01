/**
 * Reglas puras de las **posiciones** dibujadas sobre el gráfico (plan
 * `position-boxes-plan.md`, D2/D4/D5/D7/D9): un clic fija la entrada, el stop
 * va al extremo visible del lado correcto (D5) y el target es su espejo 1:1
 * (D9, solo al crear).
 *
 * Sin px, sin estilo y sin id — eso pertenece a la capa de dibujo
 * (`components/utils/boxDrawing.ts`): solo precios, tiempos y niveles, de modo
 * que las mismas reglas sirven para cualquier caja que tenga `top`/`bottom` y
 * los tres niveles.
 */

/** Lado de una posición (D4). */
export type PositionSide = 'long' | 'short'

/** Los tres precios que definen una posición (D2). */
export interface PositionLevels {
  entry: number
  stop: number
  target: number
}

/** Tirador de precio de una posición. */
export type BoxLevelHandle = keyof PositionLevels

/** Forma mínima de una caja para leer y rederivar sus niveles (D7). */
export interface LeveledBox {
  top: number
  bottom: number
  entry?: number
  stop?: number
  target?: number
}

/** Parámetros del clic que crea una posición (D4/D5). */
export interface PositionClick {
  kind: PositionSide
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
}

/** Posición creada: sin id ni estilo, que los aporta la capa de dibujo. */
export interface PositionDraft extends PositionLevels {
  kind: PositionSide
  from: number
  to: number
  top: number
  bottom: number
}

/** Último recurso del stop cuando el rango visible no da distancia (1 %). */
const STOP_FALLBACK_FRACTION = 0.01

/** Deriva el rectángulo desde los niveles: única fuente de `top`/`bottom` (D7). */
function withLevelGeometry(levels: PositionLevels): Pick<LeveledBox, 'top' | 'bottom'> {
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
export function positionFromClick(click: PositionClick): PositionDraft {
  const { kind, time, entry, visibleLow, visibleHigh, lastTime } = click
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
    kind,
    from: Math.min(time, lastTime),
    to: Math.max(time, lastTime),
    ...withLevelGeometry(levels),
    ...levels,
  }
}

/** Aplica niveles y rederiva el rectángulo (D7: creación y tiradores pasan por aquí). */
export function positionWithLevels<T extends LeveledBox>(box: T, levels: PositionLevels): T {
  return { ...box, ...levels, ...withLevelGeometry(levels) }
}

/** Niveles de una posición; `null` si la caja no los tiene (caja normal). */
export function positionLevels(box: LeveledBox): PositionLevels | null {
  const { entry, stop, target } = box
  if (entry === undefined || stop === undefined || target === undefined) return null
  return { entry, stop, target }
}

/**
 * Ratio riesgo/beneficio de una posición (1:1 ⇒ `1`); `null` si no es una
 * posición o el stop queda pegado a la entrada (riesgo 0).
 */
export function riskRewardRatio(box: LeveledBox): number | null {
  const levels = positionLevels(box)
  if (levels === null) return null

  const risk = Math.abs(levels.entry - levels.stop)
  const reward = Math.abs(levels.target - levels.entry)
  return risk > 0 ? reward / risk : null
}

/** Mueve un solo nivel (sin la regla 1:1, que es solo del clic, D9). */
export function resizePositionLevel<T extends LeveledBox>(
  box: T,
  level: BoxLevelHandle,
  price: number,
): T {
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
