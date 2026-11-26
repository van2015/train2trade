import { describe, expect, it } from 'vitest'
import { Candle, InvalidCandlesError, type CandleFields } from '@/domain/candles/candle'

function fields(overrides: Partial<CandleFields> = {}): CandleFields {
  return { time: 0, open: 10, high: 12, low: 9, close: 11, volume: 1, ...overrides }
}

describe('Candle.from', () => {
  it('construye una vela desde campos de la API (acepta strings)', () => {
    const candle = Candle.from({
      time: 1_700_000_000_000,
      open: '100.5',
      high: '110',
      low: '95.2',
      close: '108.75',
      volume: '12.4',
    })

    expect(candle).toBeInstanceOf(Candle)
    expect(candle.open).toBe(100.5)
    expect(candle.low).toBe(95.2)
    expect(candle.volume).toBe(12.4)
  })

  it('es idempotente: una instancia vuelve tal cual', () => {
    const candle = Candle.from(fields())
    expect(Candle.from(candle)).toBe(candle)
  })

  it('lanza InvalidCandlesError ante campos no finitos o ausentes', () => {
    expect(() => Candle.from(fields({ close: NaN }))).toThrow(InvalidCandlesError)
    expect(() => Candle.from(fields({ high: Infinity }))).toThrow(InvalidCandlesError)
    expect(() => Candle.from({ time: 1, open: 1, high: 1, low: 1, close: 1 })).toThrow(
      InvalidCandlesError, // sin volume
    )
  })

  it('lanza ante high < low', () => {
    expect(() => Candle.from(fields({ high: 5, low: 6 }))).toThrow(InvalidCandlesError)
    expect(() => Candle.from(fields({ high: 5, low: 6 }))).toThrow(/es menor que "low"/)
  })

  it('lanza ante valores que no son un objeto de velas', () => {
    expect(() => Candle.from(null)).toThrow(InvalidCandlesError)
    expect(() => Candle.from(null)).toThrow('se esperaba un objeto de velas')
    expect(() => Candle.from(undefined)).toThrow(InvalidCandlesError)
    expect(() => Candle.from(42)).toThrow(InvalidCandlesError)
    expect(() => Candle.from('time=1')).toThrow(InvalidCandlesError)
  })

  it('el error tiene name InvalidCandlesError y el dominio en el mensaje', () => {
    try {
      Candle.from(null)
      throw new Error('debía lanzar InvalidCandlesError')
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidCandlesError)
      expect((error as InvalidCandlesError).name).toBe('InvalidCandlesError')
      expect((error as InvalidCandlesError).message).toContain('Velas inválidas')
    }
  })

  it('el error explica el campo culpable', () => {
    expect(() => Candle.from(fields({ close: NaN }))).toThrow(/close/)
    expect(() => Candle.from({ time: 1, open: 1, high: 1, low: 1, close: 1 })).toThrow(/volume/)
  })
})

describe('comportamiento de la vela', () => {
  it('isBullish según cierre frente a apertura', () => {
    expect(Candle.from(fields({ open: 10, close: 11 })).isBullish).toBe(true)
    expect(Candle.from(fields({ open: 11, close: 10 })).isBullish).toBe(false)
    expect(Candle.from(fields({ open: 10, close: 10 })).isBullish).toBe(false)
  })

  it('serializa a JSON plano y hace round-trip con from()', () => {
    const candle = Candle.from(fields())

    expect(JSON.parse(JSON.stringify(candle))).toEqual(fields())
    expect(Candle.from(JSON.parse(JSON.stringify(candle)))).toEqual(candle)
  })
})
