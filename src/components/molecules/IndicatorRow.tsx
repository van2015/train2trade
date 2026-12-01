import { Field } from '@/components/atoms/Field'
import { Button } from '@/components/atoms/Button'
import type { IndicatorSpec } from '@/domain/strategies/spec'

export interface IndicatorRowProps {
  /** Posición en `draft.indicators`: numera los campos accesibles (`Indicador N …`). */
  index: number
  indicator: IndicatorSpec
  /** El spec resultante se guarda en el draft (el padre mantiene el historial). */
  onChange: (indicator: IndicatorSpec) => void
  onRemove: () => void
}

/**
 * Fila de un indicador del editor (§1.8): alias, tipo y valor (constante) o
 * periodo. Cambiar el tipo reinterpreta el valor —constante → periodo 14—
 * sin tocar el alias.
 */
export function IndicatorRow({ index, indicator, onChange, onRemove }: IndicatorRowProps) {
  const changeKind = (kind: IndicatorSpec['kind']) => {
    if (indicator.kind === kind) return
    onChange(
      kind === 'const'
        ? { alias: indicator.alias, kind: 'const', value: 30 }
        : {
            alias: indicator.alias,
            kind,
            period: indicator.kind === 'const' ? 14 : indicator.period,
          },
    )
  }

  return (
    <div className="rule-node__row" data-testid={`indicator-${index}`}>
      <Field label="Alias">
        <input
          type="text"
          aria-label={`Indicador ${index + 1} alias`}
          value={indicator.alias}
          onChange={(event) => onChange({ ...indicator, alias: event.target.value })}
        />
      </Field>
      <Field label="Tipo">
        <select
          aria-label={`Indicador ${index + 1} tipo`}
          value={indicator.kind}
          onChange={(event) => changeKind(event.target.value as IndicatorSpec['kind'])}
        >
          <option value="sma">SMA</option>
          <option value="ema">EMA</option>
          <option value="rsi">RSI</option>
          <option value="lowestLow">Mínimo (lowest low)</option>
          <option value="const">Constante</option>
        </select>
      </Field>
      {indicator.kind === 'const' ? (
        <Field label="Valor">
          <input
            type="number"
            step="any"
            aria-label={`Indicador ${index + 1} valor`}
            value={indicator.value}
            onChange={(event) => onChange({ ...indicator, value: Number(event.target.value) })}
          />
        </Field>
      ) : (
        <Field label="Periodo">
          <input
            type="number"
            min={1}
            step={1}
            aria-label={`Indicador ${index + 1} periodo`}
            value={indicator.period}
            onChange={(event) => onChange({ ...indicator, period: Number(event.target.value) })}
          />
        </Field>
      )}
      <Button variant="ghost" aria-label={`Quitar indicador ${index + 1}`} onClick={onRemove}>
        ✕
      </Button>
    </div>
  )
}
