import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import type { TimeRange } from '@/api/marketDataProvider'
import { fetchMissing } from '@/components/hooks/fetchMissing'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { IndexedDbCandleRepository } from '@/storage/indexedDbCandleRepository'
import { candle } from '../../support/candles'
import { fakeProvider } from '../../support/provider'

const BTC = Instrument.of('BTC', 'USDT')
const TF = Timeframe.HOUR
const T0 = 1_700_002_800_000
const HOUR = Timeframe.HOUR.ms

function candlesFor(range?: TimeRange): ReturnType<typeof candle>[] {
  if (range?.from === undefined || range?.to === undefined) return []
  const from = range.from
  const total = Math.floor((range.to - from) / HOUR) + 1
  return Array.from({ length: total }, (_, index) => candle(from + index * HOUR, 100))
}

describe('fetchMissing + IndexedDbCandleRepository', () => {
  it('las páginas descargadas por la ventana quedan en la base de IndexedDB', async () => {
    const factory = new IDBFactory()
    const repository = new IndexedDbCandleRepository(factory)
    const provider = fakeProvider({
      pageSize: 1000,
      getCandles: async (_i, _t, range) => candlesFor(range),
    })

    const outcome = await fetchMissing(
      { instrument: BTC, timeframe: TF, repository, provider },
      { from: T0, to: T0 + 9 * HOUR },
    )

    expect(outcome).toEqual({ planned: 1, loaded: 10 })
    expect(await repository.count(BTC, TF)).toBe(10)

    // Una instancia nueva sobre la misma fábrica (lo que vería tras recargar).
    const fresh = new IndexedDbCandleRepository(factory)
    expect(await fresh.count(BTC, TF)).toBe(10)
    expect(await fresh.find(BTC, TF)).toHaveLength(10)
  })

  it('dos pasadas consecutivas (zoom/pan) acumulan en la base', async () => {
    const factory = new IDBFactory()
    const repository = new IndexedDbCandleRepository(factory)
    const provider = fakeProvider({
      pageSize: 1000,
      getCandles: async (_i, _t, range) => candlesFor(range),
    })
    const deps = { instrument: BTC, timeframe: TF, repository, provider }

    await fetchMissing(deps, { from: T0, to: T0 + 4 * HOUR })
    const outcome = await fetchMissing(deps, { from: T0, to: T0 + 9 * HOUR })

    expect(outcome.planned).toBe(1)
    // La vela límite (4, posiblemente incompleta) + las nuevas5..9.
    expect(outcome.loaded).toBe(6)
    expect(await new IndexedDbCandleRepository(factory).count(BTC, TF)).toBe(10)
  })
})
