import { Field } from '@/components/atoms/Field'
import { Button } from '@/components/atoms/Button'
import { PriceExprEditor } from '@/components/molecules/PriceExprEditor'
import type { TriggerAction, TriggerSpec } from '@/domain/strategies/spec'

export interface TriggerRowProps {
  /** Posición en `draft.triggers`: numera los campos accesibles (`Trigger N …`). */
  index: number
  trigger: TriggerSpec
  /** Operandos de la expresión de precio (alias del draft, §1.1). */
  options: readonly string[]
  /** El spec resultante se guarda en el draft (el padre mantiene el historial). */
  onChange: (trigger: TriggerSpec) => void
  onRemove: () => void
}

/** Fila de un trigger: precio, acción, ejecución, fracción y borrado. */
export function TriggerRow({ index, trigger, options, onChange, onRemove }: TriggerRowProps) {
  const changeAction = (action: TriggerAction) => {
    const needsFraction = action === 'request_add' || action === 'request_reduce'
    onChange({
      ...trigger,
      action,
      fraction: needsFraction ? (trigger.fraction ?? 1) : undefined,
    })
  }

  return (
    <div className="rule-node__row" data-testid={`trigger-${index}`}>
      <PriceExprEditor
        id={`trigger-price-${index}`}
        label={`Trigger ${index + 1} precio`}
        value={trigger.price}
        options={options}
        onChange={(price) => onChange({ ...trigger, price })}
      />
      <Field label="Acción">
        <select
          aria-label={`Trigger ${index + 1} acción`}
          value={trigger.action}
          onChange={(event) => changeAction(event.target.value as TriggerAction)}
        >
          <option value="request_entry">Entrar</option>
          <option value="request_add">Añadir posición</option>
          <option value="request_reduce">Reducir posición</option>
          <option value="request_exit">Salir</option>
        </select>
      </Field>
      <Field label="Ejecución">
        <select
          aria-label={`Trigger ${index + 1} ejecución`}
          value={trigger.execution}
          onChange={(event) =>
            onChange({ ...trigger, execution: event.target.value as 'limit' | 'market' })
          }
        >
          <option value="market">A mercado</option>
          <option value="limit">Límite</option>
        </select>
      </Field>
      {(trigger.action === 'request_add' || trigger.action === 'request_reduce') && (
        <Field label="Fracción">
          <input
            type="number"
            min={0}
            max={1}
            step={0.01}
            aria-label={`Trigger ${index + 1} fracción`}
            value={trigger.fraction ?? 1}
            onChange={(event) => onChange({ ...trigger, fraction: Number(event.target.value) })}
          />
        </Field>
      )}
      <Button variant="ghost" aria-label={`Quitar trigger ${index + 1}`} onClick={onRemove}>
        ✕
      </Button>
    </div>
  )
}
