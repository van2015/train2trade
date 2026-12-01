import type { Candle } from '@/domain/candles/candle'

/**
 * Canales de conversión del chart (lightweight-charts), inyectados para poder
 * probar la escala sin la librería. **Cortan fuera de datos**: `timeToX` solo
 * responde en tiempos de vela y `xToTime` devuelve `null` en el hueco.
 */
export interface ScaleChannels {
  timeToX(time: number): number | null
  xToTime(x: number): number | null
  priceToY(price: number): number | null
  yToPrice(y: number): number | null
}

/** Las mismas conversiones, resolviendo también el hueco (fuera de datos). */
export interface GapScale {
  timeToX(time: number): number | null
  xToTime(x: number): number | null
  priceToY(price: number): number | null
  yToPrice(y: number): number | null
  /** Índice lógico del chart (fraccional; fuera de datos = hueco) → tiempo. */
  timeAtIndex(index: number): number | null
}

/**
 * Escala con hueco (plan `drawings-resize-plan.md`, D4): si el canal corta, la
 * posición se deriva de la **escala indexada** del chart —una vela, un
 * slot— anclando los extremos en las velas reales y midiendo el hueco en
 * duraciones nominales de vela (la delta más frecuente de la serie). Así pintado
 * y selección siguen compartiendo la misma conversión.
 *
 * `getCandles` es un accesor: la instancia es estable (se registra una vez) y
 * lee siempre las velas frescas, aunque lleguen datos después del montaje.
 */
export function createGapScale(
  channels: ScaleChannels,
  getCandles: () => readonly Candle[],
): GapScale {
  let cachedFor: readonly Candle[] | null = null
  let cachedBarMs: number | null = null

  const barMsOf = (candles: readonly Candle[]): number | null => {
    if (candles === cachedFor) return cachedBarMs
    cachedFor = candles
    cachedBarMs = nominalBarMs(candles)
    return cachedBarMs
  }

  return {
    timeToX: (time) => {
      const direct = channels.timeToX(time)
      if (direct !== null) return direct

      const candles = getCandles()
      const edges = edgeX(candles, channels)
      if (edges === null) return null
      if (candles.length === 1) return edges.xFirst

      const index = timeToIndex(time, candles, barMsOf(candles))
      if (index === null) return null
      return edges.xFirst + index * pxPerIndex(edges, candles)
    },

    xToTime: (x) => {
      const direct = channels.xToTime(x)
      if (direct !== null) return direct

      const candles = getCandles()
      const first = candles[0]
      if (first === undefined) return null
      if (candles.length === 1) return first.time

      const edges = edgeX(candles, channels)
      if (edges === null) return null
      const index = ((x - edges.xFirst) * (candles.length - 1)) / (edges.xLast - edges.xFirst)
      return indexToTime(index, candles, barMsOf(candles))
    },

    priceToY: (price) => {
      const direct = channels.priceToY(price)
      if (direct !== null) return direct
      const slope = priceSlope(getCandles(), channels)
      if (slope === null) return null
      return slope.yLow + (price - slope.low) * slope.slope
    },

    yToPrice: (y) => {
      const direct = channels.yToPrice(y)
      if (direct !== null) return direct
      const slope = priceSlope(getCandles(), channels)
      if (slope === null) return null
      return slope.low + (y - slope.yLow) / slope.slope
    },
    timeAtIndex: (index) => indexToTime(index, getCandles(), barMsOf(getCandles())),
  }
}

/** Coordenadas px de la primera y la última vela (los anclajes del índice). */
function edgeX(
  candles: readonly Candle[],
  channels: ScaleChannels,
): { xFirst: number; xLast: number } | null {
  const first = candles[0]
  const last = candles[candles.length - 1]
  if (first === undefined || last === undefined) return null
  const xFirst = channels.timeToX(first.time)
  if (xFirst === null) return null
  const xLast = candles.length === 1 ? xFirst : channels.timeToX(last.time)
  return xLast === null ? null : { xFirst, xLast }
}

function pxPerIndex(edges: { xFirst: number; xLast: number }, candles: readonly Candle[]): number {
  return (edges.xLast - edges.xFirst) / (candles.length - 1)
}

/** Tiempo → índice fraccionario: fuera se mide en duraciones de vela nominal. */
function timeToIndex(
  time: number,
  candles: readonly Candle[],
  barMs: number | null,
): number | null {
  const first = candles[0]
  const last = candles[candles.length - 1]
  if (first === undefined || last === undefined || barMs === null) return null

  if (time <= first.time) return (time - first.time) / barMs
  if (time >= last.time) return candles.length - 1 + (time - last.time) / barMs

  for (let index = 1; index < candles.length; index += 1) {
    const previous = candles[index - 1]
    const current = candles[index]
    if (previous === undefined || current === undefined || time > current.time) continue
    const span = current.time - previous.time
    return span <= 0 ? null : index - 1 + (time - previous.time) / span
  }
  return null
}

/** Índice fraccionario → tiempo, con el mismo anclaje en los extremos reales. */
function indexToTime(
  index: number,
  candles: readonly Candle[],
  barMs: number | null,
): number | null {
  const first = candles[0]
  const last = candles[candles.length - 1]
  if (first === undefined || last === undefined || barMs === null) return null

  if (index <= 0) return first.time + index * barMs
  if (index >= candles.length - 1) return last.time + (index - (candles.length - 1)) * barMs

  const lower = candles[Math.floor(index)]
  const upper = candles[Math.floor(index) + 1]
  if (lower === undefined || upper === undefined) return null
  return lower.time + (index - Math.floor(index)) * (upper.time - lower.time)
}

/** Delta más frecuente entre velas: la duración nominal con la que se mide el hueco. */
function nominalBarMs(candles: readonly Candle[]): number | null {
  const counts = new Map<number, number>()
  for (let index = 1; index < candles.length; index += 1) {
    const previous = candles[index - 1]
    const current = candles[index]
    if (previous === undefined || current === undefined) continue
    const delta = current.time - previous.time
    if (delta <= 0) continue
    counts.set(delta, (counts.get(delta) ?? 0) + 1)
  }

  let best: number | null = null
  let bestCount = 0
  for (const [delta, count] of counts) {
    // Empate → gana el delta más fino (la vela nominal, no un hueco de datos).
    if (count > bestCount || (count === bestCount && best !== null && delta < best)) {
      best = delta
      bestCount = count
    }
  }
  return best
}

/** Pendiente px/precio del rango de las velas, para el eje vertical. */
function priceSlope(
  candles: readonly Candle[],
  channels: ScaleChannels,
): { low: number; yLow: number; slope: number } | null {
  if (candles.length === 0) return null
  let low = Infinity
  let high = -Infinity
  for (const candle of candles) {
    if (candle.low < low) low = candle.low
    if (candle.high > high) high = candle.high
  }
  if (!(low < high)) return null

  const yLow = channels.priceToY(low)
  const yHigh = channels.priceToY(high)
  if (yLow === null || yHigh === null) return null

  const slope = (yHigh - yLow) / (high - low)
  return Number.isFinite(slope) && slope !== 0 ? { low, yLow, slope } : null
}
