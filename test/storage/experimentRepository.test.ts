import { beforeEach, describe, expect, it } from 'vitest'
import { Experiment } from '@/domain/backtest/experiment'
import { Trade } from '@/domain/execution/trade'
import { Timeframe } from '@/domain/candles/timeframe'
import { ExperimentRepository } from '@/storage/experimentRepository'
import { CorruptedStorageError } from '@/storage/errors'
import { candlesFrom, t0, PRICES } from '../support/candles'
import { MemoryStorage } from '../support/memoryStorage'
import { crossStrategy } from '../support/strategies'

const stepMs = 60_000

function experiment(overrides: Partial<Parameters<typeof Experiment.run>[0]> = {}): Experiment {
  return Experiment.run({
    strategy: crossStrategy(),
    candles: candlesFrom(PRICES, { startMs: t0, stepMs, offsetMs: 0 }),
    timeframe: Timeframe.HOUR,
    initialCapital: 1_000,
    ...overrides,
  })
}

let storage: MemoryStorage
let repository: ExperimentRepository

beforeEach(() => {
  storage = new MemoryStorage()
  repository = new ExperimentRepository(storage)
})

describe('ExperimentRepository — roundtrip (§9/§12C)', () => {
  it('save → list devuelve el mismo snapshot (trades reconstruidos como Trade)', () => {
    const snapshot = experiment().toSnapshot()
    repository.save(snapshot)

    const [found] = repository.list()
    expect(found).toEqual(snapshot)
    expect(found?.trades[0]).toBeInstanceOf(Trade)
    expect(found?.trades).toHaveLength(1)
  })

  it('mismo experimento dos veces → mismo id y una sola entrada (dedupe)', () => {
    const first = experiment().toSnapshot()
    const second = experiment().toSnapshot()
    expect(second.id).toBe(first.id)

    repository.save(first)
    repository.save(second)

    expect(repository.list()).toHaveLength(1)
  })

  it('list ordena por period.from descendente; empate por id ascendente', () => {
    const older = experiment().toSnapshot() // periodo t0
    const newer = experiment({
      candles: candlesFrom(PRICES, { startMs: t0, stepMs, offsetMs: 86_400_000 }),
    }).toSnapshot() // +1 día
    const samePeriod = experiment({ strategy: crossStrategy({ name: 'otra' }) }).toSnapshot() // mismo periodo, id distinto
    expect(samePeriod.period.from).toBe(older.period.from)

    repository.save(older)
    repository.save(newer)
    repository.save(samePeriod)

    const expectedTail = [older.id, samePeriod.id].sort()
    expect(repository.list().map((snapshot) => snapshot.id)).toEqual([newer.id, ...expectedTail])
  })
})

describe('ExperimentRepository — remove y clear', () => {
  it('remove devuelve true si existía y false si no', () => {
    const snapshot = experiment().toSnapshot()
    repository.save(snapshot)

    expect(repository.remove(snapshot.id)).toBe(true)
    expect(repository.remove(snapshot.id)).toBe(false)
    expect(repository.list()).toHaveLength(0)
  })

  it('clear elimina solo las claves de experimentos', () => {
    storage.setItem('candles:BTC/USDT:1h', '[]')
    repository.save(experiment().toSnapshot())

    repository.clear()

    expect(repository.list()).toHaveLength(0)
    expect(storage.getItem('candles:BTC/USDT:1h')).toBe('[]')
  })
})

describe('ExperimentRepository — datos corruptos', () => {
  it('JSON inválido → CorruptedStorageError', () => {
    storage.setItem('experiments:bad', '{oops')

    expect(() => repository.list()).toThrow(CorruptedStorageError)
  })

  it('snapshot con forma inválida → CorruptedStorageError', () => {
    storage.setItem('experiments:shape', JSON.stringify({ id: 'shape' }))

    expect(() => repository.list()).toThrow(CorruptedStorageError)
  })

  it('trades inválidos dentro de un snapshot válido → CorruptedStorageError', () => {
    const snapshot = experiment().toSnapshot()
    const corrupted = JSON.parse(JSON.stringify(snapshot)) as {
      trades: { qty: number }[]
    }
    corrupted.trades[0]!.qty = -1
    storage.setItem(`experiments:${snapshot.id}`, JSON.stringify(corrupted))

    expect(() => repository.list()).toThrow(CorruptedStorageError)
  })
})
