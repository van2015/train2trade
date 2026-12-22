import { vi } from 'vitest'
import { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import type { Instrument } from '@/domain/instruments/instrument'
import type { CandleRange } from '@/storage/candleRepository'

/**
 * Repositorio falso en memoria (compartido por `fetchMissing` y
 * `useProfileSeries`): `find` devuelve las velas guardadas —respetando el rango
 * inclusivo cuando se da y en orden ascendente, como el contrato— y `save` las
 * añade. Los tests observan `stored` y los `vi.fn`; aquí no hay aserciones.
 */
export function fakeRepository(initial: readonly Candle[] = []) {
  const stored = [...initial]
  return {
    find: vi.fn(async (_instrument: Instrument, _timeframe: Timeframe, range?: CandleRange) => {
      const inside = stored.filter(
        (candle) =>
          (range?.from === undefined || candle.time >= range.from) &&
          (range?.to === undefined || candle.time <= range.to),
      )
      return [...inside].sort((a, b) => a.time - b.time)
    }),
    save: vi.fn(
      async (_instrument: Instrument, _timeframe: Timeframe, added: readonly Candle[]) => {
        stored.push(...added)
      },
    ),
    stored,
  }
}
