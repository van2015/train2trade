import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Account } from '@/domain/execution/account'
import { Broker } from '@/domain/execution/broker'
import { ExecutionModelConfig } from '@/domain/execution/executionModel'
import { RiskConfig } from '@/domain/portfolio/riskManager'
import { Strategy } from '@/domain/strategies/strategy'

/**
 * Riesgo de una sesión **sin costes**: `feeBps`/`slippageBps` no se aceptan
 * aquí porque la fuente única es `execution` (§: "debe coincidir con el
 * ExecutionModel"). `runBacktest` los deriva del modelo construido.
 */
export type SessionRiskConfig = Omit<RiskConfig, 'feeBps' | 'slippageBps'>

export interface TradingSessionConfig {
  strategy: Strategy
  /** Velas ascendentes y no vacías (se validan de forma incremental al recorrerlas). */
  candles: readonly Candle[]
  /** Para la anualización del Sharpe y el registro del experimento (§12C). */
  timeframe: Timeframe
  initialCapital: number
  /** Slippage/fee: fuente única de costes; el `risk` estimado se deriva de aquí. */
  execution?: ExecutionModelConfig
  risk?: SessionRiskConfig
}

/** Problema de configuración detectado antes de ejecutar. */
export interface ConfigProblem {
  reason: string
  raw: unknown
}

/**
 * Reglas de validación de la config de sesión: **fuente única** compartida por
 * `runBacktest` (que la traduce a `BacktestError`), `Experiment.run` (a
 * `ExperimentError`) y `TradingSession` (a `TradingSessionError`), para no
 * duplicar los checks en varios módulos.
 */
export function findConfigProblem(config: TradingSessionConfig): ConfigProblem | null {
  if (config.candles.length === 0) {
    return { reason: 'se necesita al menos una vela', raw: config.candles.length }
  }
  if (!(config.timeframe instanceof Timeframe)) {
    return { reason: 'timeframe debe ser un Timeframe', raw: config.timeframe }
  }
  if (
    typeof config.initialCapital !== 'number' ||
    !Number.isFinite(config.initialCapital) ||
    config.initialCapital <= 0
  ) {
    return { reason: 'initialCapital debe ser un número finito > 0', raw: config.initialCapital }
  }
  return null
}

/**
 * Decorador del broker interno: permite envolver el `HistoricalBroker` con
 * observabilidad (p. ej. `RecordingBroker`) **sin** que el paquete `trading`
 * importe de `backtest` — así el grafo de dependencias sigue siendo un árbol
 * (`backtest → trading`, nunca al revés, §14).
 */
export type BrokerDecorator<B extends Broker> = (inner: Broker, account: Account) => B
