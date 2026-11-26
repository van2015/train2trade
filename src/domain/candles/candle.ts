import { DomainError, invalidMessage } from '@/domain/errors'

export interface CandleFields {
  /** Timestamp en milisegundos (UTC) */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export class InvalidCandlesError extends DomainError {
  constructor(reason: string, raw: unknown) {
    super('InvalidCandlesError', invalidMessage('Velas inválidas', reason, raw))
  }
}

/**
 * Value object inmutable OHLCV. Los invariantes (campos finitos, `high >= low`)
 * los garantiza `Candle.from`.
 */
export class Candle {
  readonly time: number
  readonly open: number
  readonly high: number
  readonly low: number
  readonly close: number
  readonly volume: number

  private constructor(fields: CandleFields) {
    this.time = fields.time
    this.open = fields.open
    this.high = fields.high
    this.low = fields.low
    this.close = fields.close
    this.volume = fields.volume
  }

  /** Construye validando invariantes (acepta strings numéricos). Idempotente sobre instancias. */
  static from(value: unknown): Candle {
    if (value instanceof Candle) return value
    if (value === null || typeof value !== 'object') {
      throw new InvalidCandlesError('se esperaba un objeto de velas', value)
    }
    return new Candle(Candle.toCandleFields(value))
  }

  /** Campos extraídos y validados de un objeto crudo: números finitos y `high >= low`. */
  private static toFiniteNumber(value: unknown): number | null {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : null
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  private static toCandleFields(value: object): CandleFields {
    const record = value as Record<string, unknown>
    const fields = {
      time: this.toFiniteNumber(record.time),
      open: this.toFiniteNumber(record.open),
      high: this.toFiniteNumber(record.high),
      low: this.toFiniteNumber(record.low),
      close: this.toFiniteNumber(record.close),
      volume: this.toFiniteNumber(record.volume),
    } as Record<keyof CandleFields, number | null>

    for (const key of ['time', 'open', 'high', 'low', 'close', 'volume'] as const) {
      if (fields[key] === null) {
        throw new InvalidCandlesError(`el campo "${key}" no es un número finito`, record[key])
      }
    }

    const candles = fields as unknown as CandleFields
    if (candles.high < candles.low) {
      throw new InvalidCandlesError(
        `"high" (${candles.high}) es menor que "low" (${candles.low})`,
        value,
      )
    }

    return candles
  }

  get isBullish(): boolean {
    return this.close > this.open
  }

  toJSON(): CandleFields {
    return {
      time: this.time,
      open: this.open,
      high: this.high,
      low: this.low,
      close: this.close,
      volume: this.volume,
    }
  }
}
