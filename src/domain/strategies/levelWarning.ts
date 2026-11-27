import { Candle } from '@/domain/candles/candle'
import { MarketContext } from '@/domain/strategies/marketContext'
import { evaluatePriceExpr } from '@/domain/strategies/priceExpr'
import { buildStrategy, StrategySpec } from '@/domain/strategies/spec'

/**
 * Aviso de niveles invertidos (enmienda 16): evalúa TP/SL/entrada sobre la
 * última vela. **Solo avisa, no bloquea**; con una spec aún inválida o sin
 * datos suficientes no dice nada (el error lo dirá el guardado).
 */
export function levelWarning(spec: StrategySpec, candles: readonly Candle[]): string | null {
  if (candles.length === 0) return null
  if (spec.takeProfit === undefined && spec.stopLoss === undefined) return null

  let context: MarketContext
  try {
    context = buildStrategy(spec).buildContext(candles)
  } catch {
    return null
  }

  const tp =
    spec.takeProfit !== undefined ? evaluatePriceExpr(spec.takeProfit.price, context) : null
  const sl = spec.stopLoss !== undefined ? evaluatePriceExpr(spec.stopLoss.price, context) : null
  const entry =
    spec.entry.execution === 'limit' ? evaluatePriceExpr(spec.entry.price, context) : null

  if (tp !== null && sl !== null && tp <= sl) {
    return 'Take profit no está por encima del Stop loss: se dispararía al instante.'
  }
  if (tp !== null && entry !== null && tp <= entry) {
    return 'Take profit no está por encima del precio de entrada: se dispararía al instante.'
  }
  if (sl !== null && entry !== null && sl >= entry) {
    return 'Stop loss no está por debajo del precio de entrada: se dispararía al instante.'
  }
  return null
}
