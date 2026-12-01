import { describe, expect, it } from 'vitest'
import { Candle } from '@/domain/candles/candle'
import { evaluatePreviewLevels } from '@/domain/strategies/previewLevels'
import { series } from '@/domain/strategies/priceExpr'
import { StrategySpec } from '@/domain/strategies/spec'
import { bin } from '../../support/priceExpr'

const T0 = 1_700_000_000_000

/** Vela con cierre 100 → rango de precios [90, 110] (mismo fixture del preview). */
function candles(count = 10): Candle[] {
  return Array.from({ length: count }, (_, index) =>
    Candle.from({
      time: T0 + index * 3_600_000,
      open: 100,
      high: 110,
      low: 90,
      close: 100,
      volume: 1,
    }),
  )
}

function levelSpec(overrides: Partial<StrategySpec> = {}): StrategySpec {
  return {
    name: 'niveles',
    version: 1,
    indicators: [{ alias: 'off', kind: 'const', value: 10 }],
    entry: {
      rule: { kind: 'condition', op: '>', a: 'off', b: 'close' },
      execution: 'market',
    },
    ...overrides,
  }
}

describe('evaluatePreviewLevels', () => {
  it('entrada a mercado: TP/SL evaluados con entry = cierre de la última vela', () => {
    const spec = levelSpec({
      takeProfit: { price: bin('+', 'entry', 'off'), execution: 'market' },
      stopLoss: { price: bin('-', 'entry', 'off'), execution: 'market' },
    })

    const { levels, issues } = evaluatePreviewLevels(candles(), spec)

    expect(issues).toEqual([])
    expect(levels).toEqual([
      { kind: 'tp', price: 110 },
      { kind: 'sl', price: 90 },
    ])
  })

  it('entrada límite: evalúa la entrada y el TP/SL desde su precio', () => {
    const spec = levelSpec({
      indicators: [
        { alias: 'anchor', kind: 'const', value: 95 },
        { alias: 'off', kind: 'const', value: 10 },
      ],
      entry: {
        rule: { kind: 'condition', op: '>', a: 'anchor', b: 'close' },
        price: series('anchor'),
        execution: 'limit',
      },
      takeProfit: { price: bin('+', 'entry', 'off'), execution: 'market' },
      stopLoss: { price: bin('-', 'entry', 'off'), execution: 'market' },
    })

    const { levels, issues } = evaluatePreviewLevels(candles(), spec)

    expect(issues).toEqual([])
    expect(levels).toEqual([
      { kind: 'entry', price: 95 },
      { kind: 'tp', price: 105 },
      { kind: 'sl', price: 85 },
    ])
  })

  it('triggers: se evalúan con los niveles efectivos (tp) disponibles', () => {
    const spec = levelSpec({
      takeProfit: { price: bin('+', 'entry', 'off'), execution: 'market' },
      triggers: [{ price: series('tp'), action: 'request_exit', execution: 'market' }],
    })

    const { levels, issues } = evaluatePreviewLevels(candles(), spec)

    expect(issues).toEqual([])
    expect(levels).toEqual([
      { kind: 'tp', price: 110 },
      { kind: 'trigger', triggerIndex: 0, price: 110 },
    ])
  })

  it('alias no registrado en la expresión → issue, pero el resto de niveles se evalúa', () => {
    const spec = levelSpec({
      takeProfit: { price: series('fantasma'), execution: 'market' },
      stopLoss: { price: bin('-', 'entry', 'off'), execution: 'market' },
    })

    const { levels, issues } = evaluatePreviewLevels(candles(), spec)

    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain('take profit')
    expect(issues[0]).toContain('fantasma')
    expect(levels.map((level) => level.kind)).toEqual(['sl'])
  })

  it('indicador omitido por inválido: issue en la construcción y en su expresión, sin romper el resto', () => {
    const spec = levelSpec({
      indicators: [
        { alias: 'malo', kind: 'sma', period: 0 },
        { alias: 'off', kind: 'const', value: 10 },
      ],
      takeProfit: { price: series('malo'), execution: 'market' },
      stopLoss: { price: bin('-', 'entry', 'off'), execution: 'market' },
    })

    const { levels, issues } = evaluatePreviewLevels(candles(), spec)

    expect(issues).toEqual([
      'indicador malo: Periodo inválido: se esperaba un entero >= 1 (recibido: 0)',
      'take profit: Contexto de mercado inválido: el indicador no está registrado (recibido: "malo")',
    ])
    expect(levels).toEqual([{ kind: 'sl', price: 90 }])
  })

  it('expresión en calentamiento → issue de no evaluable y sin nivel', () => {
    const spec = levelSpec({
      indicators: [{ alias: 'lento', kind: 'sma', period: 30 }],
      takeProfit: { price: series('lento'), execution: 'market' },
    })

    const { levels, issues } = evaluatePreviewLevels(candles(), spec)

    expect(issues).toEqual(['take profit no evaluable en la última vela'])
    expect(levels).toEqual([])
  })

  it('sin velas → niveles vacíos y sin issues', () => {
    const { levels, issues } = evaluatePreviewLevels([], levelSpec())

    expect(levels).toEqual([])
    expect(issues).toEqual([])
  })
})
