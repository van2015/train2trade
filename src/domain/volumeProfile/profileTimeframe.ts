import { Timeframe } from '@/domain/candles/timeframe'

/**
 * Tope de velas de un perfil: la misma regla que TradingView (< 5000 velas por
 * rango) y el mismo número que `MAX_WINDOW_CANDLES` (`src/api/windowFetch.ts`).
 * El dominio no importa de `api`, así que la constante se declara aquí.
 */
export const PROFILE_MAX_BARS = 5000

/** Ventana de cálculo de un perfil: periodo `[from, toExclusive)` en `timeframe`. */
export interface ProfileWindow {
  from: number
  toExclusive: number
  timeframe: Timeframe
}

/**
 * Ventana de cálculo de un Fixed Range Volume Profile (plan
 * `frvp-lower-timeframe-plan.md`, D2/D3): la temporalidad con la que se
 * repartirá el volumen del rango `[from, toExclusive)`, elegida **solo en
 * función del rango** — nunca del timeframe visible, que es lo que hace que el
 * histograma no cambie al cambiar de temporalidad.
 *
 * Regla de TradingView: recorre `Timeframe.ALL` (`1m…1d`, en orden ascendente)
 * y se queda con la primera con ≤ `maxBars` velas en el rango; si ni `1d` cabe
 * (rango de más de `maxBars` días) recorta el **inicio** conservando el final.
 *
 * Rango vacío o invertido ⇒ `1m` sin lanzar: quien falla es el binning
 * (`InvalidProfileRangeError` → el perfil no se pinta).
 */
export function resolveProfileWindow(
  from: number,
  toExclusive: number,
  maxBars: number = PROFILE_MAX_BARS,
): ProfileWindow {
  const range = clampToMaxBars(from, toExclusive, maxBars)
  return { ...range, timeframe: pickTimeframe(range.from, range.toExclusive, maxBars) }
}

/** Rango acotado a `maxBars` días: sin recortar si ya cabe en `1d`. */
function clampToMaxBars(
  from: number,
  toExclusive: number,
  maxBars: number,
): { from: number; toExclusive: number } {
  if (toExclusive <= from) return { from, toExclusive }
  const maxSpan = maxBars * Timeframe.DAY.ms
  if (toExclusive - from <= maxSpan) return { from, toExclusive }
  return { from: toExclusive - maxSpan, toExclusive }
}

/** Primera `Timeframe` con ≤ `maxBars` velas en el rango (la más fina que cabe). */
function pickTimeframe(from: number, toExclusive: number, maxBars: number): Timeframe {
  if (toExclusive <= from) return Timeframe.MINUTE
  for (const timeframe of Timeframe.ALL) {
    if (barsIn(from, toExclusive, timeframe) <= maxBars) return timeframe
  }
  // Inalcanzable tras el recorte (con maxBars >= 1 siempre cabe en 1d); mantiene
  // la función total sin tener que lanzar.
  return Timeframe.DAY
}

/** Velas del periodo `[from, toExclusive)` en esa temporalidad. */
function barsIn(from: number, toExclusive: number, timeframe: Timeframe): number {
  return Math.floor((toExclusive - 1 - from) / timeframe.ms) + 1
}
