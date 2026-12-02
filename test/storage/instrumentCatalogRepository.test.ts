import { beforeEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Instrument } from '@/domain/instruments/instrument'
import { CorruptedStorageError } from '@/storage/errors'
import { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'
import { INSTRUMENTS_STORE, openMarketDatabase } from '@/storage/marketDatabase'

const BTC_USDT = Instrument.of('BTC', 'USDT')
const ETH_USDT = Instrument.of('ETH', 'USDT')

let factory: IDBFactory
let repository: InstrumentCatalogRepository

/** Escribe una entrada cruda tal cual (simula datos externos corruptos). */
async function putRaw(record: unknown): Promise<void> {
  const database = await openMarketDatabase(factory)
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(INSTRUMENTS_STORE, 'readwrite')
    transaction.objectStore(INSTRUMENTS_STORE).put(record)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
}

describe('InstrumentCatalogRepository', () => {
  beforeEach(() => {
    factory = new IDBFactory()
    repository = new InstrumentCatalogRepository(factory)
  })

  it('get devuelve null si el proveedor nunca guardó', async () => {
    expect(await repository.get('binance')).toBeNull()
  })

  it('save y get hacen roundtrip de instrumentos y fetchedAt', async () => {
    await repository.save('binance', [BTC_USDT, ETH_USDT], 1_700_000_000_000)

    expect(await repository.get('binance')).toEqual({
      instruments: ['BTC/USDT', 'ETH/USDT'],
      fetchedAt: 1_700_000_000_000,
    })
  })

  it('el catálogo de un proveedor no pisa ni se lee desde el de otro', async () => {
    await repository.save('binance', [BTC_USDT], 1000)
    await repository.save('bybit', [ETH_USDT], 2000)

    expect(await repository.get('binance')).toEqual({ instruments: ['BTC/USDT'], fetchedAt: 1000 })
    expect(await repository.get('bybit')).toEqual({ instruments: ['ETH/USDT'], fetchedAt: 2000 })
  })

  it('save sobrescribe el catálogo del proveedor (refresh con TTL)', async () => {
    await repository.save('binance', [BTC_USDT], 1000)
    await repository.save('binance', [BTC_USDT, ETH_USDT], 2000)

    expect(await repository.get('binance')).toEqual({
      instruments: ['BTC/USDT', 'ETH/USDT'],
      fetchedAt: 2000,
    })
  })

  it('save de [] es un guardado válido (catálogo vacío con fecha)', async () => {
    await repository.save('bybit', [], 5000)

    expect(await repository.get('bybit')).toEqual({ instruments: [], fetchedAt: 5000 })
  })

  it('persiste entre instancias sobre la misma fábrica', async () => {
    await repository.save('binance', [BTC_USDT], 1000)

    expect(await new InstrumentCatalogRepository(factory).get('binance')).toEqual({
      instruments: ['BTC/USDT'],
      fetchedAt: 1000,
    })
  })

  it('una entrada ilegible lanza CorruptedStorageError con name correcto', async () => {
    await putRaw({ provider: 'binance', instruments: 'no-es-un-array', fetchedAt: 1000 })

    const error = await catchError(() => repository.get('binance'))

    expect(error).toBeInstanceOf(CorruptedStorageError)
    expect((error as Error).name).toBe('CorruptedStorageError')
  })
})

async function catchError(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn()
  } catch (error) {
    return error
  }
  return null
}
