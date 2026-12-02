import { Strategy, StrategyAction } from '@/domain/strategies/strategy'
import { Candle } from '@/domain/candles/candle'

/**
 * Puntos de confirmación de entrada (§2.1/§2.2): índices de las velas donde
 * `entry.rule` dispararía con la instancia **cerrada**, sin veto y con el
 * precio resuelto (si la entrada es `limit`). Barrido puro estadoless con
 * contexto por prefijo (`candles[0..i]`): no rastrea posición — es la
 * **aproximación** que usa la sesión para elegir destinos de `jump()`; las
 * pausas reales las decide la sesión con el estado vivo (los puntos reales
 * siempre están contenidos en esta lista).
 *
 * La semántica de entrada es la de `Strategy.evaluate(context, false)` — con
 * la instancia cerrada solo puede salir `RequestEntry`, `Invalidate` (veto)
 * o `None` — así que este módulo no la replica.
 *
 * O(n²) por reconstruir el contexto en cada prefijo; aceptable con series de
 * ≤ 1000 velas (riesgo §, follow-up: cálculo incremental).
 */
export function confirmationPoints(
  strategy: Strategy,
  candles: readonly Candle[],
): readonly number[] {
  const points: number[] = []
  for (let index = 0; index < candles.length; index += 1) {
    const context = strategy.buildContext(candles.slice(0, index + 1))
    if (strategy.evaluate(context, false).action === StrategyAction.RequestEntry) points.push(index)
  }
  return points
}
