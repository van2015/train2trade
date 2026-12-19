import type { Timeframe } from '@/domain/candles/timeframe'

/**
 * Contador de cierre de vela (plan `candle-close-countdown-plan.md`, D2/D3):
 * cálculos puros para el chip junto a la etiqueta del precio actual. El cierre
 * apunta al **periodo actual de reloj** sobre la rejilla del proveedor
 * (`offset = última vela % step`) — como TradingView, independientemente de lo
 * fresca que esté la serie.
 */

/**
 * Ms hasta el cierre del periodo que contiene `now` (D2). En la frontera de
 * apertura devuelve **el periodo completo** (recién abierto ⇒ cuenta desde el
 * total, no desde0). `offset` es la rejilla de las velas (0 en exchanges
 * epoch-aligned); se normaliza por si excede el periodo.
 */
export function remainingToClose(now: number, timeframe: Timeframe, offset: number): number {
  const step = timeframe.ms
  const grid = ((offset % step) + step) % step
  const elapsed = (((now - grid) % step) + step) % step
  return elapsed === 0 ? step : step - elapsed
}

/**
 * Formato del chip (D3): `mm:ss` por debajo de una hora, `H:mm:ss` hasta un
 * día y `Dd H:mm:ss` más allá (velas de1d/1w). Los segundos se redondean hacia
 * abajo — el último segundo se ve como `00:00` antes de cerrar.
 */
export function formatCloseCountdown(remainingMs: number): string {
  const seconds = Math.max(0, Math.floor(remainingMs / 1000))
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const two = (value: number): string => String(value).padStart(2, '0')

  if (days > 0) return `${days}d ${hours}:${two(minutes)}:${two(rest)}`
  if (hours > 0) return `${hours}:${two(minutes)}:${two(rest)}`
  return `${two(minutes)}:${two(rest)}`
}
