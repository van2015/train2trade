import { describe, expect, it } from 'vitest'
import { sortByMetricDesc } from '@/domain/backtest/ranking'

describe('sortByMetricDesc (orden único del ranking §13)', () => {
  function ranked(sharpeValue: number | null, tag: string) {
    return {
      tag,
      metrics: {
        netProfit: 0,
        roi: 0,
        maxDrawdown: 0,
        sharpe: sharpeValue,
        profitFactor: null,
        winRate: null,
        avgTrade: null,
        expectancy: null,
      },
    }
  }

  it('ordena descendente y los empates conservan el orden de entrada', () => {
    const a = ranked(10, 'a')
    const b = ranked(30, 'b')
    const c = ranked(10, 'c')
    const d = ranked(20, 'd')

    expect(sortByMetricDesc([a, b, c, d], 'sharpe').map((item) => item.tag)).toEqual([
      'b',
      'd',
      'a',
      'c',
    ])
  })

  it('los null van al final y conservan su orden de entrada', () => {
    const n1 = ranked(null, 'n1')
    const v1 = ranked(5, 'v1')
    const n2 = ranked(null, 'n2')
    const v2 = ranked(50, 'v2')

    expect(sortByMetricDesc([n1, v1, n2, v2], 'sharpe').map((item) => item.tag)).toEqual([
      'v2',
      'v1',
      'n1',
      'n2',
    ])
  })
})
