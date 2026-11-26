import { ExperimentSnapshot } from '@/domain/backtest/experiment'
import { Metrics } from '@/domain/backtest/metrics'
import { PRICES, STEP_MS, t0 } from './candles'

/** Métricas §9 de referencia (valores planos para comparar y ordenar). */
export const BASE_METRICS: Metrics = {
  netProfit: 10,
  roi: 0.01,
  maxDrawdown: 0.02,
  sharpe: 1.5,
  profitFactor: 2,
  winRate: 0.5,
  avgTrade: 5,
  expectancy: 2.5,
}

/** Snapshot de referencia (periodo de la serie E2E, sin trades). */
export function snapshot(overrides: Partial<ExperimentSnapshot> = {}): ExperimentSnapshot {
  return {
    id: 'aaa',
    strategyId: 'sma-cross@1',
    fingerprint: 'deadbeef',
    instrument: 'BTC/USDT',
    timeframe: '1h',
    period: { from: t0, to: t0 + (PRICES.length - 1) * STEP_MS },
    initialCapital: 1_000,
    execution: { slippageBps: 0, feeBps: 0 },
    risk: { maxPositionFraction: 1, minCashReserve: 0, feeBps: 0, slippageBps: 0 },
    metrics: { ...BASE_METRICS },
    finalEquity: 1_010,
    equityCurve: [{ time: t0, equity: 1_000 }],
    trades: [],
    ...overrides,
  }
}
