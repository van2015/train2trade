import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import { type MarketDataSource, useMarketData } from '@/components/hooks/useMarketData'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { CandleRepository } from '@/storage/candleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const NO_PROVIDER: MarketDataProvider = { getCandles: async () => [] }

/** Serie regular del par activo: `count` velas separadas un `timeframe`. */
function seed(repository: CandleRepository, timeframe: Timeframe, count: number): void {
  repository.save(
    BTC,
    timeframe,
    Array.from({ length: count }, (_, index) =>
      candle(1_700_000_000_000 + index * timeframe.ms, 100),
    ),
  )
}

describe('useMarketData', () => {
  it('el par y sus velas cambian juntos: ninguna fuente expuesta mezcla timeframe y serie', () => {
    const repository = new CandleRepository(new MemoryStorage())
    seed(repository, Timeframe.HOUR, 10)
    seed(repository, Timeframe.MINUTE, 10)

    const seen: MarketDataSource[] = []
    const { result } = renderHook(() => {
      const data = useMarketData({ repository, provider: NO_PROVIDER })
      seen.push(data.source)
      return data
    })

    act(() => {
      result.current.onTimeframeChange(Timeframe.MINUTE)
    })

    // Cada render publica un `source` coherente: la separación entre velas es la
    // del timeframe que dice representar (si no, una ventana planea «huecos» que
    // no existen y el auto-fetch dispara una lluvia de peticiones).
    for (const source of seen) {
      const [first, second] = source.candles
      if (first === undefined || second === undefined) continue
      const spacing = second.time - first.time
      expect(spacing, `fuente con timeframe ${source.timeframe}`).toBe(source.timeframe.ms)
    }

    expect(result.current.source.timeframe).toBe(Timeframe.MINUTE)
    expect(result.current.candles).toHaveLength(10)
    expect(result.current.source.candles).toBe(result.current.candles)
  })

  it('un almacenamiento de velas corrupto deja la serie vacía y avisa en el status', () => {
    const storage = new MemoryStorage()
    storage.setItem('candles:BTC/USDT:1h', '{no es json')
    const repository = new CandleRepository(storage)

    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    expect(result.current.candles).toEqual([])
    expect(result.current.status).toEqual({
      kind: 'error',
      text: 'Datos corruptos en "candles:BTC/USDT:1h": el JSON no es válido',
    })
  })
})
