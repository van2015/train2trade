import { describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { type FetchDeps, describeFetchError, fetchMissing } from '@/components/hooks/fetchMissing'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'
import { fakeProvider as baseFakeProvider } from '../../support/provider'
import { fakeRepository } from '../../support/repository'

const BTC = Instrument.of('BTC', 'USDT')
const TF = Timeframe.HOUR
const T0 = 1_700_002_800_000 // hora epoch alineada (472223 × 3 600 000), como las de Binance
const HOUR = Timeframe.HOUR.ms
const PAGE_SIZE = 1000 // tope de página que declara el proveedor falso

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

/** Proveedor falso: devuelve las velas del rango pedido. */
function fakeProvider() {
  return baseFakeProvider({
    pageSize: PAGE_SIZE,
    getCandles: vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) => candlesFor(range)),
  })
}

/** Ídem, pero la página `failOnCall` lanza un error de red. */
function flakyProvider(failOnCall: number) {
  let calls = 0
  return baseFakeProvider({
    pageSize: PAGE_SIZE,
    getCandles: vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) => {
      calls += 1
      if (calls === failOnCall) throw new Error('red caída')
      return candlesFor(range)
    }),
  })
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

  it('force vuelve a pedir el rango aunque esté cubierto', async () => {
    const repository = fakeRepository([0, 1, 2, 3, 4].map(at))
    const provider = fakeProvider()

    const outcome = await fetchMissing(
      depsOf(repository, provider),
      { from: T0, to: T0 + 4 * HOUR },
      { force: true },
    )

    expect(outcome).toEqual({ planned: 1, loaded: 5 })
    expect(provider.getCandles).toHaveBeenCalledWith(BTC, TF, { from: T0, to: T0 + 4 * HOUR })
  })

  it('re-pedir con force no duplica velas (upsert del repositorio)', async () => {
    const repository = new StorageCandleRepository(new MemoryStorage())
    await repository.save(BTC, TF, [0, 1, 2, 3, 4].map(at))
    const provider = fakeProvider()
    const range = { from: T0, to: T0 + 4 * HOUR }

    await fetchMissing(depsOf(repository, provider), range, { force: true })
    await fetchMissing(depsOf(repository, provider), range, { force: true })

    expect(provider.getCandles).toHaveBeenCalledTimes(2)
    expect(await repository.count(BTC, TF)).toBe(5)
  })

  it('trocea el rango pedido en páginas de ≤ pageSize y las guarda todas', async () => {
    const repository = fakeRepository()
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 11_999 * HOUR,
    })

    expect(outcome).toEqual({ planned: 12, loaded: 12_000 })
    expect(provider.getCandles).toHaveBeenCalledTimes(12)
    for (const [, , range] of provider.getCandles.mock.calls) {
      const page = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
      expect(page).toBeLessThanOrEqual(provider.pageSize)
    }
    expect(repository.save).toHaveBeenCalledTimes(12)
  })

  // T3 (window-pagination-plan.md): las páginas bajan en paralelo acotado —
  // una pasada de 5 cabe en≈ 1 RTT en vez de 5 seguidas.
  it('descarga en paralelo acotado: hasta 5 páginas en vuelo sin esperar', async () => {
    const PARALLEL = 5 // MAX_PARALLEL_PAGES (lo exporta fetchMissing)
    const PAGES = 12
    const repository = fakeRepository()
    const gates: Array<() => void> = []
    const getCandles = vi.fn<MarketDataProvider['getCandles']>(
      (_i, _t, range) =>
        new Promise<readonly Candle[]>((resolve) => {
          gates.push(() => resolve(candlesFor(range)))
        }),
    )

    const pending = fetchMissing(
      depsOf(repository, baseFakeProvider({ pageSize: PAGE_SIZE, getCandles })),
      {
        from: T0,
        to: T0 + 11_999 * HOUR,
      },
    )
    // Se captura tras la lectura (async) pero sin liberar páginas: con la
    // descarga secuencial solo habría 1 en vuelo, no el primer lote completo.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const firstBatch = getCandles.mock.calls.length

    try {
      while (gates.length > 0 || getCandles.mock.calls.length < PAGES) {
        expect(gates.length).toBeLessThanOrEqual(PARALLEL) // nunca más de 5 en vuelo
        gates.splice(0).forEach((release) => release())
        await new Promise((resolve) => setTimeout(resolve, 0))
      }

      const outcome = await pending
      // Todo el primer lote se lanza de golpe: una pasada ≈ 1 RTT.
      expect(firstBatch).toBe(PARALLEL)
      expect(outcome).toEqual({ planned: 12, loaded: 12_000 })
      expect(getCandles).toHaveBeenCalledTimes(PAGES)
      expect(repository.save).toHaveBeenCalledTimes(PAGES)
    } finally {
      // Drena cualquier ola lanzada tras un fallo: sus claves se quedarían
      // clavadas en `inFlight` (compartida del módulo) y contagiarian el resto
      // de tests del fichero, que comparten rango.
      for (let wave = 0; wave < 10 && gates.length > 0; wave += 1) {
        gates.splice(0).forEach((release) => release())
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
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

  it('la última vela descargada como barra en curso se refresca al traer datos nuevos', async () => {
    // La vela4 se descargó mientras se formaba: cierre provisional999 (así
    // devuelve Binance la kline en curso y no se filtra).
    const repository = new StorageCandleRepository(new MemoryStorage())
    const incomplete = Candle.from({ ...at(4).toJSON(), close: 999 })
    await repository.save(BTC, TF, [at(0), at(1), at(2), at(3), incomplete])
    const provider = fakeProvider() // devolvería la vela4 ya cerrada (cierre100)

    // Pan/rango con datos nuevos (vela5): la vela4 está cerrada ahora.
    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 5 * HOUR,
    })

    // La petición arranca en la vela límite (no en la siguiente): refresco + nueva.
    expect(outcome.loaded).toBe(2)
    expect(provider.getCandles).toHaveBeenCalledWith(BTC, TF, {
      from: T0 + 4 * HOUR,
      to: T0 + 5 * HOUR,
    })
    const stored = await repository.find(BTC, TF)
    // Con el hueco calculado «vela4+1 → …» la vela4 quedaba para siempre en999.
    expect(stored[4]?.close).toBe(100)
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

  it('dos repositorios distintos no comparten la página en vuelo', async () => {
    const first = fakeRepository()
    const second = fakeRepository()
    const provider = fakeProvider()
    const range = { from: T0, to: T0 + HOUR }

    // La página en vuelo se guarda en su destino: otra fuente con el mismo
    // rango la baja ella — si compartieran la promesa, el segundo repositorio
    // se quedaría sin datos.
    await Promise.all([
      fetchMissing(depsOf(first, provider), range),
      fetchMissing(depsOf(second, provider), range),
    ])

    expect(provider.getCandles).toHaveBeenCalledTimes(2)
    expect(first.stored).toHaveLength(2)
    expect(second.stored).toHaveLength(2)
  })

  it('un error de red corta el lanzamiento y conserva lo guardado (D10)', async () => {
    const repository = fakeRepository()
    const provider = flakyProvider(3) // la 3ª página se cae

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 11_999 * HOUR,
    })

    expect(outcome.planned).toBe(12)
    // El primer error corta el lanzamiento: las 4 restantes del primer lote ya
    // estaban en vuelo, terminan y guardan; la 6ª jamás se pide.
    expect(outcome.loaded).toBe(4_000)
    expect(outcome.error).toEqual(new Error('red caída'))
    expect(provider.getCandles).toHaveBeenCalledTimes(5)
    expect(repository.save).toHaveBeenCalledTimes(4)
  })

  it('la cuota al guardar detiene la pasada con lo ya guardado', async () => {
    let saves = 0
    const repository = {
      find: vi.fn(async () => []),
      save: vi.fn(async (_i: Instrument, _t: Timeframe, _added: readonly Candle[]) => {
        saves += 1
        // La cuota sigue llena: todo lo posterior a la 1ª página también topa.
        if (saves >= 2) throw new DOMException('full', 'QuotaExceededError')
      }),
    }
    const provider = fakeProvider()

    const outcome = await fetchMissing(depsOf(repository, provider), {
      from: T0,
      to: T0 + 11_999 * HOUR,
    })

    expect(outcome.planned).toBe(12)
    expect(outcome.loaded).toBe(1_000) // solo la 1ª página se guardó
    expect(outcome.error).toBeInstanceOf(DOMException)
    expect(provider.getCandles).toHaveBeenCalledTimes(5) // el 1er fallo corta el lanzamiento
    expect(repository.save).toHaveBeenCalledTimes(5)
  })

  it('un repositorio ilegible devuelve error sin llamar al proveedor', async () => {
    const repository = {
      find: vi.fn(async () => {
        throw new Error('JSON inválido')
      }),
      save: vi.fn(async () => {}),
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
      { onPlanned },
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

  it('force sigue recortando el extremo al presente (D8)', async () => {
    const now = Date.now()
    const repository = fakeRepository()
    const provider = fakeProvider()

    const outcome = await fetchMissing(
      depsOf(repository, provider),
      { from: now - 10 * HOUR, to: now + 5 * HOUR },
      { force: true },
    )

    const [first] = provider.getCandles.mock.calls
    expect(first?.[2]?.to ?? Infinity).toBeLessThanOrEqual(now)
    expect(outcome.planned).toBeGreaterThan(0)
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
