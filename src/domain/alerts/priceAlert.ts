import { DomainError, invalidMessage } from '@/domain/errors'

export class InvalidPriceAlertError extends DomainError {
  constructor(reason: string, raw?: unknown) {
    super('InvalidPriceAlertError', invalidMessage('Alerta de precio inválida', reason, raw))
  }
}

export type AlertStatus = 'active' | 'triggered'

/** Forma serializable de una alerta (persistencia y tests). */
export interface PriceAlertFields {
  id: string
  price: number
  status: AlertStatus
  createdAt: number
  /** Unix ms del disparo; `null` si sigue activa. */
  triggeredAt: number | null
}

/**
 * Alerta de precio inmutable (plan `price-alerts-plan.md`, D1): creada en un
 * precio objetivo y disparada **una sola vez** al cruzarlo (D2), desde un
 * estado `active` a `triggered` (y de vuelta con `rearmed`). El reloj y el
 * id los aporta el llamador (el dominio no lee `Date.now`).
 */
export class PriceAlert {
  readonly id: string
  readonly price: number
  readonly status: AlertStatus
  readonly createdAt: number
  readonly triggeredAt: number | null

  private constructor(fields: PriceAlertFields) {
    this.id = fields.id
    this.price = fields.price
    this.status = fields.status
    this.createdAt = fields.createdAt
    this.triggeredAt = fields.triggeredAt
  }

  /** Alerta activa; precio no finito o ≤ 0 → `InvalidPriceAlertError`. */
  static of(price: unknown, id: string, now: number): PriceAlert {
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      throw new InvalidPriceAlertError('el precio debe ser un número finito > 0', price)
    }
    if (typeof id !== 'string' || id === '') {
      throw new InvalidPriceAlertError('el id debe ser un string no vacío', id)
    }
    return new PriceAlert({ id, price, status: 'active', createdAt: now, triggeredAt: null })
  }

  /** Revive desde su forma serializada; forma ajena o inconsistente ⇒ `null`. */
  static from(value: unknown): PriceAlert | null {
    if (value === null || typeof value !== 'object') return null
    const { id, price, status, createdAt, triggeredAt } = value as Record<string, unknown>
    if (
      typeof id !== 'string' ||
      id === '' ||
      typeof price !== 'number' ||
      !Number.isFinite(price) ||
      price <= 0 ||
      (status !== 'active' && status !== 'triggered') ||
      typeof createdAt !== 'number' ||
      !Number.isFinite(createdAt)
    ) {
      return null
    }
    if (status === 'triggered') {
      // Una disparada sin su timestamp es inconsistente: se descarta.
      if (typeof triggeredAt !== 'number' || !Number.isFinite(triggeredAt)) return null
      return new PriceAlert({ id, price, status, createdAt, triggeredAt })
    }
    // `active`: el campo no aplica — se normaliza a `null` sin tirar la alerta.
    return new PriceAlert({ id, price, status, createdAt, triggeredAt: null })
  }

  /** Copia disparada (D2): una alerta dispara una sola vez. */
  triggered(at: number): PriceAlert {
    return new PriceAlert({ ...this.fields(), status: 'triggered', triggeredAt: at })
  }

  /** Copia rearmada: vuelve a `active` sin disparo. */
  rearmed(): PriceAlert {
    return new PriceAlert({ ...this.fields(), status: 'active', triggeredAt: null })
  }

  toJSON(): PriceAlertFields {
    return this.fields()
  }

  private fields(): PriceAlertFields {
    return {
      id: this.id,
      price: this.price,
      status: this.status,
      createdAt: this.createdAt,
      triggeredAt: this.triggeredAt,
    }
  }
}

/**
 * ¿Cruzó el precio objetivo entre dos valores consecutivos? (D2): lados
 * distintos del objetivo o toque exacto — un salto de 100 a 120 sobre 110
 * también cuenta como cruce.
 */
export function crossesAlert(previous: number, next: number, price: number): boolean {
  return (previous - price) * (next - price) <= 0
}

/**
 * Secuencia de ids de alerta (patrón `syncBoxSequence`): solo sube y se
 * re-adelanta a las ids restauradas para que las nuevas no colisionen.
 */
let alertSequence = 0

export function syncAlertSequence(alerts: readonly { id: string }[]): void {
  for (const alert of alerts) {
    const match = /^alert(\d+)$/.exec(alert.id)
    if (match === null) continue
    alertSequence = Math.max(alertSequence, Number(match[1]))
  }
}

/** Siguiente id de alerta (`alert1`, `alert2`, …). */
export function nextAlertId(): string {
  alertSequence += 1
  return `alert${alertSequence}`
}
