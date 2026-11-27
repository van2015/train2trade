import { MAX_CANDLES } from '@/api/candleRequest'
import type { TimeRange } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'

/** Velas acumuladas que la ventana acepta cargar en una ampliación (techo de auto-fetch). */
export const MAX_WINDOW_CANDLES = 5 * MAX_CANDLES

/**
 * Peticiones que una sola pasada de auto-carga puede hacer: complementa el techo
 * de velas, que no limita el número de peticiones cuando los huecos son
 * pequeños (p. ej. la separación entre velas de otro timeframe).
 */
export const MAX_WINDOW_REQUESTS = 20

/** Rango con ambos límites decididos (el planificador trabaja sobre estos). */
interface Span {
  from: number
  to: number
}

/**
 * Rango deseado + velas ya disponibles → trozos a pedir al proveedor, cada uno
 * ≤ `MAX_CANDLES` y sin exceder `MAX_WINDOW_CANDLES` en total (el recorte se
 * hace por el inicio del rango, en orden ascendente).
 *
 * `available` se asume ordenado ascendentemente (contrato de `CandleRepository`).
 * `[]` = todo cubierto; `from > to` → `RangeError` (mismo contrato que
 * `candleLimitForRange`); rango sin decidir (`{}`) → `[]`.
 *
 * Un hueco de una sola vela viaja con `to = from + 1`: `candleLimitForRange`
 * exige `from < to` estricto, y el proveedor seguiría pidiendo solo esa vela.
 */
export function planWindowRequests(
  range: TimeRange,
  available: readonly Candle[],
  timeframe: Timeframe,
): TimeRange[] {
  const wanted = resolveRange(range, timeframe)
  if (wanted === null) return []

  const gaps = uncoveredSpans(wanted, available, timeframe)
  const requests: TimeRange[] = []
  let budget = MAX_WINDOW_CANDLES

  for (const gap of gaps) {
    if (budget <= 0 || requests.length >= MAX_WINDOW_REQUESTS) break
    const candles = Math.min(spanCount(gap, timeframe), budget)
    budget -= candles
    requests.push(
      ...splitIntoRequests(
        { from: gap.from, to: gap.from + (candles - 1) * timeframe.ms },
        timeframe,
      ),
    )
  }

  return requests
}

/**
 * Rango deseado acotado al techo: los límites sin decidir se anclan al otro
 * extremo contando `MAX_WINDOW_CANDLES` velas; rango invertido → `RangeError`.
 */
function resolveRange(range: TimeRange, timeframe: Timeframe): Span | null {
  const { from, to } = range
  if (from === undefined && to === undefined) return null
  if (from !== undefined && to !== undefined && from > to) {
    throw new RangeError('Rango de fechas inválido: from no puede ser mayor que to')
  }

  const room = (MAX_WINDOW_CANDLES - 1) * timeframe.ms
  const start = from ?? Math.max(0, (to as number) - room)
  const end = Math.min(to ?? start + room, start + room)
  return { from: start, to: end }
}

/** Tramos sin velas dentro del rango, en orden ascendente. */
function uncoveredSpans(wanted: Span, available: readonly Candle[], timeframe: Timeframe): Span[] {
  const step = timeframe.ms
  const inside = available
    .filter((candle) => candle.time >= wanted.from && candle.time <= wanted.to)
    .sort((a, b) => a.time - b.time)

  if (inside.length === 0) return [wanted]

  const gaps: Span[] = []
  let previous: Candle | undefined

  for (const current of inside) {
    if (previous === undefined) {
      if (current.time - step >= wanted.from) {
        gaps.push({ from: wanted.from, to: current.time - step })
      }
    } else if (current.time - previous.time > step) {
      gaps.push({ from: previous.time + step, to: current.time - step })
    }
    previous = current
  }

  if (previous !== undefined && previous.time + step <= wanted.to) {
    gaps.push({ from: previous.time + step, to: wanted.to })
  }

  return gaps
}

/** Velo que cubre un rango alineado al timeframe (ambos límites inclusivos). */
function spanCount(span: Span, timeframe: Timeframe): number {
  return Math.floor((span.to - span.from) / timeframe.ms) + 1
}

/** Trocea un tramo en peticiones de ≤ `MAX_CANDLES` velas. */
function splitIntoRequests(span: Span, timeframe: Timeframe): TimeRange[] {
  const step = timeframe.ms
  const total = spanCount(span, timeframe)
  const requests: TimeRange[] = []

  for (let taken = 0; taken < total; taken += MAX_CANDLES) {
    const candles = Math.min(MAX_CANDLES, total - taken)
    const from = span.from + taken * step
    const to = from + (candles - 1) * step
    requests.push({ from, to: to === from ? from + 1 : to })
  }

  return requests
}
