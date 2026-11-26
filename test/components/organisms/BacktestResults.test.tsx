import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { BacktestResults } from '@/components/organisms/BacktestResults'
import { Experiment } from '@/domain/backtest/experiment'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { candlesFrom, t0, PRICES } from '../../support/candles'
import { crossStrategy } from '../../support/strategies'
import { seriesMock } from '../../support/lightweightChartsMock'

vi.mock('lightweight-charts', () => import('../../support/lightweightChartsMock'))

const step = 60_000

const CANDLES: Candle[] = candlesFrom(PRICES, { startMs: t0, stepMs: step })

/** Ejecuta el mismo backtest que el formulario del panel (parámetros por defecto: fee/slippage 0). */
function runExperiment(fast: number, slow: number, capital = 1000): Experiment {
  const strategy = crossStrategy({ name: 'sma-cross', fast, slow })
  return Experiment.run({
    strategy,
    candles: CANDLES,
    timeframe: Timeframe.HOUR,
    initialCapital: capital,
    execution: { slippageBps: 0, feeBps: 0 },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  seriesMock.created.length = 0
})

describe('BacktestResults', () => {
  it('sin experimento muestra el estado vacío', () => {
    render(<BacktestResults experiment={null} />)

    expect(screen.getByTestId('backtest-results-empty')).toHaveTextContent(
      'Ejecuta un backtest para ver los resultados aquí',
    )
    expect(screen.queryByTestId('backtest-summary')).not.toBeInTheDocument()
    expect(screen.queryByTestId('backtest-metrics')).not.toBeInTheDocument()
    expect(document.querySelector('.equity-chart')).not.toBeInTheDocument()
  })

  it('muestra resumen, métricas, equity y trades', () => {
    render(<BacktestResults experiment={runExperiment(2, 3)} />)

    const summary = screen.getByTestId('backtest-summary')
    expect(summary).toHaveTextContent('sma-cross@1')
    expect(summary).toHaveTextContent('1 trade · 0 ganadores · 1 perdedor')
    expect(summary).toHaveTextContent('equity final')

    const metrics = screen.getByTestId('backtest-metrics')
    expect(metrics).toHaveTextContent('Beneficio neto')
    expect(metrics).toHaveTextContent('-230.76923077') // 769.23 − 1000
    expect(metrics).toHaveTextContent('ROI')
    expect(metrics).toHaveTextContent('-23.08%')
    expect(metrics).toHaveTextContent('Drawdown máximo')
    expect(metrics).toHaveTextContent('Win rate')
    expect(metrics).toHaveTextContent('0.00%')
    expect(metrics).toHaveTextContent('Sharpe')
    expect(metrics).toHaveTextContent('Profit factor')

    expect(document.querySelector('.equity-chart')).toBeInTheDocument()
    expect(seriesMock.created[0]?.setData).toHaveBeenCalledTimes(1)

    const trades = screen.getByTestId('backtest-trades')
    expect(trades).toHaveTextContent('Pérdida')
  })

  it('las métricas no definidas se muestran como guion', () => {
    render(<BacktestResults experiment={runExperiment(10, 30)} />) // sin señales: no cruzan en 9 velas

    expect(screen.getByText('Win rate').closest('tr')).toHaveTextContent('—')
    expect(screen.getByText('Profit factor').closest('tr')).toHaveTextContent('—')
    expect(screen.queryByTestId('backtest-trades')).not.toBeInTheDocument()
  })

  it('al cambiar de experimento se muestran sus resultados', () => {
    const { rerender } = render(<BacktestResults experiment={runExperiment(2, 3, 1000)} />)
    expect(screen.getByTestId('backtest-metrics')).toHaveTextContent('-230.76923077')

    rerender(<BacktestResults experiment={runExperiment(2, 3, 2000)} />)

    const metrics = screen.getByTestId('backtest-metrics')
    expect(metrics).toHaveTextContent('-461.53846154')
    expect(metrics).not.toHaveTextContent('-230.76923077')
  })
})
