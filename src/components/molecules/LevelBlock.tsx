import { Field } from '@/components/atoms/Field'
import { PriceExprEditor } from '@/components/molecules/PriceExprEditor'
import type { PriceExpr } from '@/domain/strategies/priceExpr'

/** Clave de un nivel TP/SL en el draft (§1.5). */
export type LevelKey = 'takeProfit' | 'stopLoss'

/** Nivel tal y como vive en el draft: ausente ⇒ desactivado. */
export interface LevelValue {
  price: PriceExpr
  execution: 'limit' | 'market'
}

export interface LevelBlockProps {
  levelKey: LevelKey
  label: string
  level: LevelValue | undefined
  /** Operandos de la expresión de precio (alias del draft, §1.1). */
  options: readonly string[]
  /** `true` activa el nivel (valor por defecto), `false` lo elimina del draft. */
  onToggle: (active: boolean) => void
  onChange: (level: LevelValue) => void
}

/**
 * Par checkbox + editor de un nivel TP/SL: al activarlo el padre crea el valor
 * por defecto y al desactivarlo lo elimina del draft; mientras tanto solo se
 * emiten los cambios de precio/ejecución.
 */
export function LevelBlock({
  levelKey,
  label,
  level,
  options,
  onToggle,
  onChange,
}: LevelBlockProps) {
  return (
    <div data-testid={levelKey}>
      <Field check label={label}>
        <input
          type="checkbox"
          checked={level !== undefined}
          onChange={(event) => onToggle(event.target.checked)}
        />
      </Field>
      {level !== undefined && (
        <>
          <PriceExprEditor
            id={`${levelKey}-price`}
            label={`${label} precio`}
            value={level.price}
            options={options}
            onChange={(price) => onChange({ ...level, price })}
          />
          <Field label={<>{label} ejecución</>}>
            <select
              aria-label={`${label} ejecución`}
              value={level.execution}
              onChange={(event) =>
                onChange({ ...level, execution: event.target.value as 'limit' | 'market' })
              }
            >
              <option value="market">A mercado</option>
              <option value="limit">Límite</option>
            </select>
          </Field>
        </>
      )}
    </div>
  )
}
