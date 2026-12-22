import type { TimeRange } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'

/** Ancho máximo de la ventana en velas (zoom out incluido, D2): el único tope.
 *  No es un techo de importación — el recuento de una pasada lo deciden los
 *  huecos del rango pedido (plan `window-pagination-plan.md`). Decisión de
 *  viewport: no se deriva del `pageSize` del proveedor (ese lo aplica
 *  `planWindowRequests` al trocear). */
export const MAX_WINDOW_CANDLES = 5000

/**
 * Umbral de fusión (D9): con más huecos que esto en una pasada se planifica el
 * tramo completo (el merge del repositorio absorbe el solape) en lugar de
 * abandonar el resto del rango. Mantiene acotadas las peticiones patológicas
 * (serie poco densa) sin dejar huecos sin cubrir.
 */
export const MAX_WINDOW_REQUESTS = 20

/**
 * Ancho máximo de la ventana (D2): si el rango CERRADO lo supera, recorta el
 * inicio preservando `to` (D7: el presente siempre visible). Los límites sin
 * decidir no se tocan — los ancla `resolveRange` con este mismo ancho.
 */
export function clampRangeWidth(
  range: TimeRange,
  timeframe: Timeframe,
  max: number = MAX_WINDOW_CANDLES,
): TimeRange {
  const { from, to } = range
  if (from === undefined || to === undefined) return range
  if (Math.floor((to - from) / timeframe.ms) + 1 <= max) return range
  return { from: Math.max(0, to - (max - 1) * timeframe.ms), to }
}

/**
 * Acota un rango que **llega al presente** a la última página de datos
 * (`[ahora − (pageSize−1)×timeframe, …]`) — plan `anchored-window-fetch-plan.md`
 * (D1). Es el anti-puente del reporte (2026-12-18): con datos de hace días, el
 * auto-fetch deja de caminar desde la última vela hasta hoy página a página y
 * solo pide **la ventana desde la fecha actual**; el resto del hueco se rellena
 * «al acercarse» (D5 revisado del plan live-feed). Un rango **histórico** (su
 * `to` no llega a la primera vela de la página) o con algún límite sin decidir
 * queda intacto (D3): su hueco se sigue pidiendo entero.
 */
export function clampToRecentWindow(
  range: TimeRange,
  timeframe: Timeframe,
  pageSize: number,
  now: number = Date.now(),
): TimeRange {
  const { from, to } = range
  if (from === undefined || to === undefined) return range
  const windowStart = now - (pageSize - 1) * timeframe.ms
  if (to < windowStart) return range
  return { from: Math.max(from, windowStart), to }
}

/** Rango con ambos límites decididos (el planificador trabaja sobre estos). */
interface Span {
  from: number
  to: number
}

export interface PlanOptions {
  /**
   * Planifica el rango **entero aunque esté cubierto** (plan
   * `force-refetch-plan.md`, D2): los huecos se sustituyen por el tramo
   * alineado completo. El offset de la rejilla sigue saliendo de la serie
   * almacenada — con `available` vacío una vela no alineada a la época no
   * planificaría nada (el hueco quedaría fuera de la rejilla).
   */
  force?: boolean
}

/**
 * Rango deseado + velas ya disponibles → trozos a pedir al proveedor, **todos**
 * los huecos y cada trozo ≤ `pageSize` (una petición = una página; el tope lo
 * declara el proveedor en `MarketDataProvider.pageSize`), con los bordes
 * **alineados a la rejilla de los datos**: el proveedor solo sirve velas
 * en su rejilla y un borde desalineado perdía la vela que caía en él (costuras
 * de 1 vela entre páginas). Sin techo de recuento: el plan lo deciden los huecos
 * (plan `window-pagination-plan.md`, D1/D3).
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
  pageSize: number,
  options: PlanOptions = {},
): TimeRange[] {
  const wanted = resolveRange(range, timeframe)
  if (wanted === null) return []

  const gaps =
    options.force === true
      ? fullSpan(wanted, available, timeframe)
      : uncoveredSpans(wanted, available, timeframe)
  return mergeIfPathological(gaps).flatMap((gap) => splitIntoRequests(gap, timeframe, pageSize))
}

/** Tramo alineado **entero** del rango deseado (offset de la serie); sin puntos de rejilla → `[]`. */
function fullSpan(wanted: Span, available: readonly Candle[], timeframe: Timeframe): Span[] {
  const step = timeframe.ms
  const first = available[0]
  const offset = first === undefined ? 0 : first.time % step
  const span = alignedSpan(wanted, step, offset)
  return span === null ? [] : [span]
}

/** Más huecos que el umbral (D9) → un solo tramo; si no, hueco a hueco. */
function mergeIfPathological(gaps: readonly Span[]): readonly Span[] {
  if (gaps.length <= MAX_WINDOW_REQUESTS) return gaps
  const first = gaps[0]
  const last = gaps[gaps.length - 1]
  if (first === undefined || last === undefined) return gaps
  return [{ from: first.from, to: last.to }]
}

/**
 * Rango con ambos límites decidido se usa tal cual (**sin recorte**: el ancho
 * lo puso quien llamó — el viewport ya vino acotado con `clampRangeWidth` o son
 * las fechas del usuario). Los límites sin decidir se anclan al otro extremo
 * contando `MAX_WINDOW_CANDLES` velas (ancho de ventana); invertido →
 * `RangeError`.
 */
function resolveRange(range: TimeRange, timeframe: Timeframe): Span | null {
  const { from, to } = range
  if (from === undefined && to === undefined) return null
  if (from !== undefined && to !== undefined && from > to) {
    throw new RangeError('Rango de fechas inválido: from no puede ser mayor que to')
  }

  const room = (MAX_WINDOW_CANDLES - 1) * timeframe.ms
  if (from === undefined) return { from: Math.max(0, (to as number) - room), to: to as number }
  if (to === undefined) return { from, to: from + room }
  return { from, to }
}

/**
 * Tramos sin velas dentro del rango, en orden ascendente y **con los bordes en
 * la rejilla de los datos** (offset de la primera vela; 0 = época, p. ej.
 * Binance): el proveedor solo devuelve velas de su rejilla, así que pedir un
 * rango desalineado perdía la vela de cada borde y dejaba costuras de 1 vela
 * entre páginas consecutivas.
 */
function uncoveredSpans(wanted: Span, available: readonly Candle[], timeframe: Timeframe): Span[] {
  const step = timeframe.ms
  const first = available[0]
  const offset = first === undefined ? 0 : first.time % step
  const inside = available
    .filter((candle) => candle.time >= wanted.from && candle.time <= wanted.to)
    .sort((a, b) => a.time - b.time)

  if (inside.length === 0) {
    const span = alignedSpan(wanted, step, offset)
    return span === null ? [] : [span]
  }

  const gaps: Span[] = []
  let previous: Candle | undefined

  for (const current of inside) {
    if (previous === undefined) {
      const from = alignUp(wanted.from, step, offset)
      if (from <= current.time - step) {
        gaps.push({ from, to: current.time - step })
      }
    } else if (current.time - previous.time > step) {
      gaps.push({ from: previous.time + step, to: current.time - step })
    }
    previous = current
  }

  if (previous !== undefined) {
    const from = previous.time + step
    const to = alignDown(wanted.to, step, offset)
    if (from <= to) {
      // La vela anterior al hueco pudo descargarse como barra en curso (cierre
      // provisional): se re-pide incluyéndola —el upsert la refresca— en lugar
      // de empezar en la siguiente. Solo si hay hueco real: una serie cubierta
      // no genera peticiones (el fit no vuelve a pedir nada).
      gaps.push({ from: previous.time, to })
    }
  }

  return gaps
}

/** Primer punto de rejilla ≥ `x` (offset de la serie; 0 = múltiplo de `step`). */
function alignUp(x: number, step: number, offset: number): number {
  const rest = (((x - offset) % step) + step) % step
  return rest === 0 ? x : x + (step - rest)
}

/** Último punto de rejilla ≤ `x` (offset de la serie; 0 = múltiplo de `step`). */
function alignDown(x: number, step: number, offset: number): number {
  const rest = (((x - offset) % step) + step) % step
  return x - rest
}

/** Tramo del rango con los bordes en la rejilla; sin puntos de rejilla dentro → `null`. */
function alignedSpan(wanted: Span, step: number, offset: number): Span | null {
  const from = alignUp(wanted.from, step, offset)
  const to = alignDown(wanted.to, step, offset)
  return from > to ? null : { from, to }
}

/** Velo que cubre un rango alineado al timeframe (ambos límites inclusivos). */
function spanCount(span: Span, timeframe: Timeframe): number {
  return Math.floor((span.to - span.from) / timeframe.ms) + 1
}

/** Trocea un tramo en peticiones de ≤ `pageSize` velas. */
function splitIntoRequests(span: Span, timeframe: Timeframe, pageSize: number): TimeRange[] {
  const step = timeframe.ms
  const total = spanCount(span, timeframe)
  const requests: TimeRange[] = []

  for (let taken = 0; taken < total; taken += pageSize) {
    const candles = Math.min(pageSize, total - taken)
    const from = span.from + taken * step
    const to = from + (candles - 1) * step
    requests.push({ from, to: to === from ? from + 1 : to })
  }

  return requests
}
