import { Hint } from '@/components/atoms/Hint'
import { StrategySpec } from '@/domain/strategies/spec'

export interface StrategyHintProps {
  strategy: StrategySpec | null
  /** Prefijo del panel (`backtest`, `replay`, `tf`): fija los dos testids. */
  prefix: string
}

/**
 * Estrategia activa del panel: aviso si no hay ninguna (§1.9) o
 * `nombre@versión` en caso contrario.
 */
export function StrategyHint({ strategy, prefix }: StrategyHintProps) {
  if (strategy === null) {
    return (
      <Hint data-testid={`${prefix}-no-strategy`}>
        Sin estrategia seleccionada: elige una en "Estrategia".
      </Hint>
    )
  }
  return (
    <Hint data-testid={`${prefix}-strategy-hint`}>
      Estrategia: {strategy.name}@{strategy.version}
    </Hint>
  )
}
