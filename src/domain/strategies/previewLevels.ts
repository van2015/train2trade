import { Candle } from '@/domain/candles/candle'
import { describeError } from '@/domain/errors'
import { IndicatorValue } from '@/domain/indicators/indicator'
import { MarketContext } from '@/domain/strategies/marketContext'
import { evaluatePriceExpr, PriceExpr } from '@/domain/strategies/priceExpr'
import { buildIndicator, IndicatorSpec, StrategySpec } from '@/domain/strategies/spec'

/**
 * Evaluación de los niveles de operación de un draft sobre la última vela
 * (plan `strategy-preview-plan.md`): entrada límite, TP/SL con **entrada
 * hipotética** y triggers con los tres niveles disponibles (§1.1).
 *
 * No ejecuta nada (ni `buildStrategy` ni backtest) y cada evaluación es
 * individual: `null` o excepción ⇒ issue, sin romper el resto. Devuelve
 * precios y `kind` — el id, la etiqueta y el color los pinta la capa de UI.
 */

export type StrategyLevelKind = 'entry' | 'tp' | 'sl' | 'trigger'

export interface StrategyLevel {
  kind: StrategyLevelKind
  /** Índice (0-based) del trigger; presente solo cuando `kind === 'trigger'`. */
  triggerIndex?: number
  price: number
}

export interface EvaluatedLevels {
  levels: StrategyLevel[]
  issues: string[]
}

/**
 * Niveles evaluados en la última vela: entrada límite (con su precio), TP/SL
 * con la entrada ya materializada y triggers con `entry`/`sl`/`tp` (§1.1).
 */
export function evaluatePreviewLevels(
  candles: readonly Candle[],
  spec: StrategySpec,
): EvaluatedLevels {
  const issues: string[] = []
  if (candles.length === 0) return { levels: [], issues }

  // 1. Indicadores uno a uno: un periodo inválido no bloquea los demás.
  const indicators: Record<string, IndicatorValue[]> = {}
  spec.indicators.forEach((indicator, index) => {
    try {
      indicators[indicator.alias] = buildIndicator(indicator).calculate(candles)
    } catch (error) {
      issues.push(indicatorIssue(indicator, index, error))
    }
  })

  // 2. Contexto base (las velas deben venir ordenadas y normalizadas).
  let context: MarketContext
  try {
    context = MarketContext.from({ candles, indicators })
  } catch (error) {
    issues.push(`contexto: ${describeError(error)}`)
    return { levels: [], issues }
  }

  const lastClose = candles[candles.length - 1]?.close
  if (lastClose === undefined) return { levels: [], issues } // inalcanzable (guard superior)

  const levels: StrategyLevel[] = []

  // 3. Entrada: solo `limit` tiene precio evaluado; la hipótesis para TP/SL
  //    es ese precio y, si no evalúa, el cierre actual (market → siempre).
  let entryHyp = lastClose
  if (spec.entry.execution === 'limit') {
    const price = evaluateLevel(spec.entry.price, context, 'entrada', issues)
    if (price !== null) {
      entryHyp = price
      levels.push({ kind: 'entry', price })
    }
  }
  const withEntry = context.withLevels({ entry: entryHyp })

  // 4. TP/SL con `entry` ya materializado (p. ej. `entry * 1.02`).
  let tp: number | null = null
  if (spec.takeProfit !== undefined) {
    tp = evaluateLevel(spec.takeProfit.price, withEntry, 'take profit', issues)
    if (tp !== null) levels.push({ kind: 'tp', price: tp })
  }
  let sl: number | null = null
  if (spec.stopLoss !== undefined) {
    sl = evaluateLevel(spec.stopLoss.price, withEntry, 'stop loss', issues)
    if (sl !== null) levels.push({ kind: 'sl', price: sl })
  }
  const withLevels = withEntry.withLevels({ tp, sl })

  // 5. Triggers: pueden usar `entry`/`sl`/`tp` (§1.1).
  spec.triggers?.forEach((trigger, index) => {
    const price = evaluateLevel(trigger.price, withLevels, `trigger ${index + 1}`, issues)
    if (price !== null) levels.push({ kind: 'trigger', triggerIndex: index, price })
  })

  return { levels, issues }
}

/** Evaluación de un nivel con captura: `null` o excepción ⇒ issue + `null`. */
function evaluateLevel(
  expr: PriceExpr,
  context: MarketContext,
  label: string,
  issues: string[],
): number | null {
  try {
    const price = evaluatePriceExpr(expr, context)
    if (price === null) issues.push(`${label} no evaluable en la última vela`)
    return price
  } catch (error) {
    issues.push(`${label}: ${describeError(error)}`)
    return null
  }
}

/** Issue de indicador inválido; alias vacío → posición `#N` (a medio editar). */
export function indicatorIssue(spec: IndicatorSpec, index: number, error: unknown): string {
  return `indicador ${indicatorName(spec, index)}: ${describeError(error)}`
}

function indicatorName(spec: IndicatorSpec, index: number): string {
  return spec.alias !== '' ? spec.alias : `#${index + 1}`
}
