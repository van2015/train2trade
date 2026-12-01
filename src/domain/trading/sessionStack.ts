import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Broker } from '@/domain/execution/broker'
import {
  ExecutionModel,
  ExecutionModelConfig,
  NextOpenExecutionModel,
} from '@/domain/execution/executionModel'
import { HistoricalBroker } from '@/domain/execution/historicalBroker'
import { Portfolio } from '@/domain/portfolio/portfolio'
import { RiskConfig, RiskManager } from '@/domain/portfolio/riskManager'
import { StrategyInstance } from '@/domain/strategies/strategyInstance'
import { MarketClock } from '@/domain/time/marketClock'
import { StrategyRunner } from '@/domain/trading/strategyRunner'
import type { BrokerDecorator, TradingSessionConfig } from '@/domain/trading/config'

/** Piezas del stack que `TradingSession` expone a sus consumidores. */
export interface SessionStack<B extends Broker> {
  readonly candles: readonly Candle[]
  readonly timeframe: Timeframe
  readonly portfolio: Portfolio
  readonly riskManager: RiskManager
  readonly executionModel: ExecutionModel
  readonly executionConfig: Required<ExecutionModelConfig>
  readonly riskConfig: Required<RiskConfig>
  readonly broker: B
  readonly clock: MarketClock
  readonly instance: StrategyInstance
  readonly runner: StrategyRunner
}

/**
 * Ensambla el stack de la Fase 3 (`Portfolio + RiskManager + HistoricalBroker +
 * StrategyRunner + MarketClock`): fuente única de las piezas de una sesión,
 * de modo que añadir una no exige repetirla por motor (§7). La validación de la
 * config la hace el constructor de `TradingSession`, que traduce a su error.
 */
export function buildSessionStack<B extends Broker>(
  config: TradingSessionConfig,
  decorateBroker?: BrokerDecorator<B>,
): SessionStack<B> {
  const { strategy, candles, timeframe, initialCapital, execution, risk } = config

  const portfolio = new Portfolio(initialCapital)
  const executionModel = new NextOpenExecutionModel(execution)
  // Costes estimados := costes reales (fuente única: `execution`).
  const riskManager = new RiskManager({ ...risk, ...executionModel.config })
  const inner = new HistoricalBroker(portfolio, executionModel)
  const decorated: Broker = decorateBroker !== undefined ? decorateBroker(inner, portfolio) : inner
  // Sin decorador `B` es `Broker` (default del genérico): el cast solo estrecha
  // el tipo; la instancia es exactamente el broker construido arriba.
  const broker = decorated as B

  const clock = new MarketClock()
  const runner = new StrategyRunner(strategy, broker, portfolio, riskManager, clock)

  return {
    candles,
    timeframe,
    portfolio,
    riskManager,
    executionModel,
    executionConfig: executionModel.config,
    riskConfig: riskManager.config,
    broker,
    clock,
    instance: runner.instance,
    runner,
  }
}
