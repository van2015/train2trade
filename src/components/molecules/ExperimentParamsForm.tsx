import { Field } from '@/components/atoms/Field'
import { Params } from '@/components/utils/backtestForm'

export interface ExperimentParamsFormProps {
  value: Params
  onChange: (key: keyof Params, value: string) => void
}

/**
 * Campos del experimento compartidos por Backtest, Replay y Test-Forward:
 * capital inicial, comisión y slippage. La validación vive en `validate`
 * (`backtestForm.ts`); aquí solo se edita el crudo.
 */
export function ExperimentParamsForm({ value, onChange }: ExperimentParamsFormProps) {
  return (
    <div className="panel-form">
      <Field label="Capital inicial">
        <input
          type="number"
          min={0}
          step="any"
          value={value.capital}
          onChange={(event) => onChange('capital', event.target.value)}
        />
      </Field>
      <Field label="Comisión (bps)">
        <input
          type="number"
          min={0}
          step="any"
          value={value.feeBps}
          onChange={(event) => onChange('feeBps', event.target.value)}
        />
      </Field>
      <Field label="Slippage (bps)">
        <input
          type="number"
          min={0}
          step="any"
          value={value.slippageBps}
          onChange={(event) => onChange('slippageBps', event.target.value)}
        />
      </Field>
    </div>
  )
}
