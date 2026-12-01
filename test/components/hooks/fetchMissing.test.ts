import { describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { MAX_CANDLES } from '@/api/candleRequest'
import { type FetchDeps, describeFetchError, fetchMissing } from '@/components/hooks/fetchMissing'
import type { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { candle } from '../../support/candles'

const BTC = Instrument.of('BTC', 'USDT')
const TF = Timeframe.HOUR
const T0 = 1_700_002_800_000 // hora epoch alineada (472223 × 3 600 000), como las de Binance
const HOUR = Timeframe.HOUR.ms

/** Vela horaria en el índice `index` de la serie base. */
function at(index: number): Candle {
  return candle(T0 + index * HOUR, 100)
}

/** Velas que devolvería el proveedor para un rango horario alineado. */
function candlesFor(range?: TimeRange): Candle[] {
  if (range?.from === undefined || range?.to === undefined) return []
  const from = range.from
  return Array.from({ length: Math.floor((range.to - from) / HOUR) + 1 }, (_, index) =>
    candle(from + index * HOUR, 100),
  )
}

/** Repositorio falso: `find` devuelve la serie en memoria; `save` la amplía. */
function fakeRepository(initial: readonly Candle[] = [], events?: string[]) {
  const stored = [...initial]
  return {
    find: vi.fn((_instrument: Instrument, _timeframe: Timeframe) => [...stored]),
    save: vi.fn((_instrument: Instrument, _timeframe: Timeframe, added: readonly Candle[]) => {
      events?.push('save')
      stored.push(...added)
    }),
    stored,
  }
}

/** Proveedor falso que registra cada llamada en `events` (si se pasa). */
function fakeProvider(events?: string[]) {
  return {
    getCandles: vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) => {
      events?.push('fetch')
      return candlesFor(range)
    }),
  }
}

/** Ídem, pero la página `failOnCall` lanza un error de red. */
function flakyProvider(failOnCall: number) {
  let calls = 0
  return {
    getCandles: vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) => {
      calls += 1
      if (calls === failOnCall) throw new Error('red caída')
      return candlesFor(range)
    }),
  }
}

function depsOf(repository: FetchDeps['repository'], provider: MarketDataProvider): FetchDeps {
  return { instrument: BTC, timeframe: TF, repository, provider }
}

describe('fetchMissing', () => {
  it('un rango ya cubierto no pide ni guarda nada', async () => {
    const repository = fakeRepository([0, 1, 2, 3, 4].map(at))
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 4 * HOUR,
    })

    expect(outcome).toEqual({ planned: 0, loaded: 0 })
    expect(provider.getCandles).not.toHaveBeenCalled()
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('trocea el rango pedido en páginas de ≤ 1000 y guarda cada página en su momento', async () => {
    const events: string[] = []
    const repository = fakeRepository([], events)
    const provider = fakeProvider(events)

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 11_999 * HOUR,
    })

    expect(outcome).toEqual({ planned: 12, loaded: 12_000 })
    expect(provider.getCandles).toHaveBeenCalledTimes(12)
    for (const [, , range] of provider.getCandles.mock.calls) {
      const page = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
      expect(page).toBeLessThanOrEqual(MAX_CANDLES)
    }
    expect(repository.save).toHaveBeenCalledTimes(12)
    const expected: string[] = []
    for (let page = 0; page < 12; page += 1) expected.push('fetch', 'save')
    expect(events).toEqual(expected) // secuencial, página a página
  })

  it('solo pide el hueco que falta del repositorio', async () => {
    const repository = fakeRepository([0, 1, 2, 3, 4, 7, 8, 9].map(at))
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 9 * HOUR,
    })

    expect(outcome).toEqual({ planned: 1, loaded: 2 })
    expect(provider.getCandles).toHaveBeenCalledTimes(1)
    expect(provider.getCandles).toHaveBeenCalledWith(BTC, TF, {
      from: T0 + 5 * HOUR,
      to: T0 + 6 * HOUR,
    })
  })

  it('dos pasadas concurrentes del mismo rango piden cada página una sola vez', async () => {
    const repository = fakeRepository()
    const provider = fakeProvider()
    const range = { from: T0, to: T0 + 11_999 * HOUR }

    const [first, second] = await Promise.all([
      fetchMissing(depsOf(repository, provider), range),
      fetchMissing(depsOf(repository, provider), range),
    ])

    expect(provider.getCandles).toHaveBeenCalledTimes(12) // no 24
    expect(repository.save).toHaveBeenCalledTimes(12)
    expect(first.loaded).toBe(12_000)
    expect(second.loaded).toBe(12_000)
  })

  it('un error de red detiene la pasada: conserva lo guardado y no sigue pidiendo', async () => {
    const repository = fakeRepository()
    const provider = flakyProvider(3) // la 3ª página se cae

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 11_999 * HOUR,
    })

    expect(outcome.planned).toBe(12)
    expect(outcome.loaded).toBe(2_000) // las 2 páginas anteriores sí se guardaron
    expect(outcome.error).toEqual(new Error('red caída'))
    expect(provider.getCandles).toHaveBeenCalledTimes(3)
    expect(repository.save).toHaveBeenCalledTimes(2)
  })

  it('la cuota al guardar detiene la pasada con lo ya guardado', async () => {
    let saves = 0
    const repository = {
      find: vi.fn(() => []),
      save: vi.fn((_i: Instrument, _t: Timeframe, _added: readonly Candle[]) => {
        saves += 1
        if (saves === 2) throw new DOMException('full', 'QuotaExceededError')
      }),
    }
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 11_999 * HOUR,
    })

    expect(outcome.planned).toBe(12)
    expect(outcome.loaded).toBe(1_000) // la 1ª página se guardó; la 2ª no
    expect(outcome.error).toBeInstanceOf(DOMException)
    expect(provider.getCandles).toHaveBeenCalledTimes(2)
  })

  it('un repositorio ilegible devuelve error sin llamar al proveedor', async () => {
    const repository = {
      find: vi.fn(() => {
        throw new Error('JSON inválido')
      }),
      save: vi.fn(),
    }
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 4 * HOUR,
    })

    expect(outcome).toMatchObject({ planned: 0, loaded: 0 })
    expect(outcome.error).toEqual(new Error('JSON inválido'))
    expect(provider.getCandles).not.toHaveBeenCalled()
  })

  it('avisa del plan antes de la primera página (onPlanned)', async () => {
    const repository = fakeRepository()
    const provider = fakeProvider()
    const onPlanned = vi.fn()

    await fetchMissing(
      depsOf(repository, provider),
      { from: T0, to: T0 + 11_999 * HOUR },
      onPlanned,
    )

    expect(onPlanned).toHaveBeenCalledWith(12)
    // Sincrónico con el plan: el llamante decide su estado (p. ej. `busy`)
    // antes de que empiece a llegar datos y sin planificar dos veces.
    const plannedAt = onPlanned.mock.invocationCallOrder[0] ?? 0
    const fetchedAt = provider.getCandles.mock.invocationCallOrder[0] ?? Infinity
    expect(plannedAt).toBeLessThan(fetchedAt)
  })

  it('un rango enteramente futuro no pide nada (D8)', async () => {
    const now = Date.now()
    const repository = fakeRepository()
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: now + 2 * HOUR,
      to: now + 5 * HOUR,
    })

    expect(outcome).toEqual({ planned: 0, loaded: 0 })
    expect(provider.getCandles).not.toHaveBeenCalled()
  })

  it('el extremo pedido nunca supera el presente (D8)', async () => {
    const now = Date.now()
    const repository = fakeRepository()
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: now - 10 * HOUR,
      to: now + 5 * HOUR, // la mitad futura se recorta
    })

    expect(provider.getCandles).toHaveBeenCalledTimes(1)
    const [first] = provider.getCandles.mock.calls
    expect(first?.[2]?.to ?? Infinity).toBeLessThanOrEqual(now)
    // 10 horas completas entre el inicio y el presente; los bordes parciales
    // («ahora» no cae en la hora) se recortan a la rejilla (10) y en el peor
    // caso (reloj justo en la hora) cabe también la vela del presente (11).
    expect(outcome.loaded).toBeGreaterThanOrEqual(10)
    expect(outcome.loaded).toBeLessThanOrEqual(11)
  })
})

describe('describeFetchError', () => {
  it('la cuota se traduce a un mensaje legible con las velas guardadas', () => {
    const quota = new DOMException('full', 'QuotaExceededError')

    const text = describeFetchError(quota, 5)

    expect(text).toContain('Almacenamiento lleno')
    expect(text).toContain('5 velas')
  })

  it('otros errores conservan su mensaje', () => {
    expect(describeFetchError(new Error('red caída'), 0)).toBe('red caída')
  })
})
