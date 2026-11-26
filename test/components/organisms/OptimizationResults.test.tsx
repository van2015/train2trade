import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import {
  OptimizationResults,
  type OptimizationViewState,
} from '@/components/organisms/OptimizationResults'
import { formatMetric } from '@/components/utils/backtestForm'
import { runOptimization } from '@/domain/backtest/optimization'
import { analyzeRobustness } from '@/domain/backtest/robustness'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { candlesFrom, t0, PRICES } from '../../support/candles'
import { crossStrategy } from '../../support/strategies'

const stepMs = 60_000

const CANDLES: Candle[] = candlesFrom(PRICES, { startMs: t0, stepMs: stepMs })

/** Misma semántica que el formulario de `OptimizationPanel`: SMA(fast)/SMA(slow) por combinación. */
function buildView(
  grid: Readonly<Record<string, readonly number[]>>,
  metric: 'netProfit' | 'winRate',
): OptimizationViewState {
  const optimization = runOptimization({
    buildStrategy: (params) =>
      crossStrategy({ name: 'sma-cross', fast: params.fast ?? 10, slow: params.slow ?? 30 }),
    grid,
    metric,
    base: { candles: CANDLES, timeframe: Timeframe.HOUR, initialCapital: 1_000 },
  })

  let robustness: AnalysisState = null
  let note: string | null = null
  try {
    robustness = analyzeRobustness(optimization)
  } catch (caught) {
    note = caught instanceof Error ? caught.message : String(caught)
  }
  return { optimization, robustness, note }
}

type AnalysisState = OptimizationViewState['robustness']

describe('OptimizationResults', () => {
  it('sin resultados muestra el estado vacío', () => {
    render(<OptimizationResults view={null} />)

    expect(screen.getByTestId('opt-results-empty')).toHaveTextContent(
      'Ejecuta una optimización para ver los resultados aquí',
    )
    expect(screen.queryByTestId('opt-runs')).not.toBeInTheDocument()
    expect(screen.queryByTestId('opt-robustness')).not.toBeInTheDocument()
  })

  it('pinta la tabla de runs ordenada y el informe de robustez', () => {
    const view = buildView({ fast: [2, 3], slow: [3, 4] }, 'netProfit')
    render(<OptimizationResults view={view} />)

    const table = screen.getByTestId('opt-runs')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    // la primera fila es el mejor de la métrica (misma semántica que rankBy)
    expect(rows[0]).toHaveTextContent(
      `fast ${view.optimization.best.params.fast} · slow ${view.optimization.best.params.slow}`,
    )
    expect(rows[0]).toHaveTextContent(
      formatMetric(view.optimization.best.metrics.netProfit, 'money'),
    )

    const robustness = screen.getByTestId('opt-robustness')
    expect(robustness).toHaveTextContent('Mejor')
    expect(robustness).toHaveTextContent('Media')
    expect(robustness).toHaveTextContent('Plateau')
    expect(robustness).toHaveTextContent('Sensibilidad')
    expect(robustness).toHaveTextContent('fast')
    expect(robustness).toHaveTextContent('slow')
  })

  it('si la métrica es null en todas, muestra los runs y una nota (sin crash)', () => {
    const view = buildView({ fast: [10], slow: [30] }, 'winRate')
    render(<OptimizationResults view={view} />)

    expect(screen.getByTestId('opt-runs')).toBeInTheDocument()
    expect(within(screen.getByTestId('opt-runs')).getAllByRole('row')).toHaveLength(2)
    expect(screen.getByTestId('opt-note')).toHaveTextContent('winRate')
    expect(screen.queryByTestId('opt-robustness')).not.toBeInTheDocument()
  })
})
