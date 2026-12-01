import { ReactNode } from 'react'
import type { Position } from '@/domain/execution/position'
import { StrategyState } from '@/domain/strategies/strategyInstance'
import { formatChartPrice } from '@/components/utils/chartFormat'

const STRATEGY_LABELS: Record<StrategyState, string> = {
  [StrategyState.WaitingForSignal]: 'Esperando señal',
  [StrategyState.WaitingForEntryFill]: 'Entrada en vuelo',
  [StrategyState.WaitingForExitSignal]: 'Esperando salida',
  [StrategyState.WaitingForExitFill]: 'Salida en vuelo',
}

export interface SessionReadoutProps {
  /** Prefijo de los `data-testid` de las filas (`tf` | `replay`). */
  prefix: string
  /** Id de la fila "Estrategia": asimetría heredada (`tf-state` / `replay-strategy`). */
  stateTestId: string
  equity: number
  cash: number
  position: Position | null
  strategyState: StrategyState
  pending: number
  /** Fila extra al final (puntos pendientes de test-forward). */
  extra?: ReactNode
}

/** Lectura en vivo de la cuenta de una sesión (replay o test-forward). */
export function SessionReadout({
  prefix,
  stateTestId,
  equity,
  cash,
  position,
  strategyState,
  pending,
  extra,
}: SessionReadoutProps) {
  return (
    <dl className="replay-readout" data-testid={`${prefix}-readout`}>
      <div>
        <dt>Equity</dt>
        <dd data-testid={`${prefix}-equity`}>{formatChartPrice(equity)}</dd>
      </div>
      <div>
        <dt>Efectivo</dt>
        <dd data-testid={`${prefix}-cash`}>{formatChartPrice(cash)}</dd>
      </div>
      <div>
        <dt>Posición</dt>
        <dd data-testid={`${prefix}-position`}>
          {position === null
            ? 'sin posición'
            : `${formatChartPrice(position.qty)} @ ${formatChartPrice(position.avgEntryPrice)}`}
        </dd>
      </div>
      <div>
        <dt>Estrategia</dt>
        <dd data-testid={stateTestId}>{STRATEGY_LABELS[strategyState]}</dd>
      </div>
      <div>
        <dt>Órdenes en vuelo</dt>
        <dd data-testid={`${prefix}-pending`}>{pending}</dd>
      </div>
      {extra}
    </dl>
  )
}
