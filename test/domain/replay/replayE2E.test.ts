import { describe, expect, it } from 'vitest'
import { runBacktest } from '@/domain/backtest/backtest'
import { MarketReplayEngine } from '@/domain/replay/replayEngine'
import { ExecutionEvent } from '@/domain/trading/strategyRunner'
import { candlesFrom, t0, PRICES } from '../../support/candles'
import { baseConfig } from '../../support/sessions'

const stepMs = 60_000

const CANDLES = candlesFrom(PRICES, { startMs: t0, stepMs })

describe('Replay E2E — simulación interactiva (Fase 5)', () => {
  it('una sesión paso a paso reproduce exactamente el backtest (motor compartido, §7)', () => {
    const backtest = runBacktest(baseConfig(CANDLES))

    const engine = new MarketReplayEngine(baseConfig(CANDLES))
    const equityCurve: { time: number; equity: number }[] = []
    const events: ExecutionEvent[] = []
    while (engine.status !== 'finished') {
      const step = engine.step()
      const candle = engine.session.candles[step.index]
      if (candle !== undefined) {
        equityCurve.push({ time: step.time, equity: engine.session.portfolio.equity(candle.close) })
      }
      events.push(...step.events)
    }

    expect(equityCurve).toEqual(backtest.equityCurve)
    expect(events).toEqual(backtest.events)
    expect(engine.session.broker.orders).toEqual(backtest.orders)
    expect(engine.session.broker.trades).toEqual(backtest.trades)
    expect(equityCurve[equityCurve.length - 1]?.equity).toBe(backtest.finalEquity)
    expect(backtest.trades).toHaveLength(1)
  })
})
