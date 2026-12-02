import { beforeEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { CorruptedStorageError } from '@/storage/candleRepository'
import { IndexedDbCandleRepository } from '@/storage/indexedDbCandleRepository'
import {
  CANDLES_BY_PROVIDER_STORE,
  CANDLES_STORE,
  MARKET_DB_NAME,
  openMarketDatabase,
} from '@/storage/marketDatabase'

function candle(time: number, close = 1.5): Candle {
  return Candle.from({ time, open: 1, high: 2, low: 0.5, close, volume: 10 })
}

const BTC_USDT = Instrument.of('BTC', 'USDT')
const ETH_USDT = Instrument.of('ETH', 'USDT')

let factory: IDBFactory
let repository: IndexedDbCandleRepository

/** Escribe un registro crudo tal cual (simula datos externos corruptos). */
async function putRaw(factory: IDBFactory, record: unknown): Promise<void> {
  const database = await openMarketDatabase(factory)
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(CANDLES_BY_PROVIDER_STORE, 'readwrite')
    transaction.objectStore(CANDLES_BY_PROVIDER_STORE).put(record)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
}

/** Todas las entradas del almacén de velas por proveedor, crudas. */
async function getAllRecords(factory: IDBFactory): Promise<unknown[]> {
  const database = await openMarketDatabase(factory)
  const records = await new Promise<unknown[]>((resolve, reject) => {
    const request = database
      .transaction(CANDLES_BY_PROVIDER_STORE, 'readonly')
      .objectStore(CANDLES_BY_PROVIDER_STORE)
      .getAll()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  database.close()
  return records
}

/** Crea el DB en su versión 1 (esquema legado: store `candles` sin proveedor). */
async function seedLegacyDatabase(factory: IDBFactory): Promise<void> {
  const request = factory.open(MARKET_DB_NAME, 1)
  await new Promise<void>((resolve, reject) => {
    request.onupgradeneeded = () => {
      request.result.createObjectStore(CANDLES_STORE, {
        keyPath: ['instrument', 'timeframe', 'time'],
      })
    }
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
  const database = request.result
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(CANDLES_STORE, 'readwrite')
    transaction.objectStore(CANDLES_STORE).put({
      instrument: 'BTC/USDT',
      timeframe: '1h',
      time: 1000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 10,
    })
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
}

describe('IndexedDbCandleRepository', () => {
  beforeEach(() => {
    factory = new IDBFactory()
    repository = new IndexedDbCandleRepository(factory)
  })

  describe('save / find', () => {
    it('guarda y devuelve las velas ordenadas ascendentes', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(3000), candle(1000), candle(2000)])

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([
        candle(1000),
        candle(2000),
        candle(3000),
      ])
    })

    it('acumula entre guardados: dedupe con gana-la-nueva y orden final', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000), candle(2000)])
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(2000, 9), candle(3000)])

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([
        candle(1000),
        candle(2000, 9),
        candle(3000),
      ])
    })

    it('save([]) es no-op: no hay nada que contar ni listar', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [])

      expect(await repository.count(BTC_USDT, Timeframe.HOUR)).toBe(0)
      expect(await repository.listInstruments()).toEqual([])
    })

    it('persiste entre instancias sobre la misma fábrica', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000)])
      const other = new IndexedDbCandleRepository(factory)

      expect(await other.find(BTC_USDT, Timeframe.HOUR)).toEqual([candle(1000)])
    })

    it('find devuelve instancias de Candle revividas, no registros crudos', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000)])
      const [first] = await repository.find(BTC_USDT, Timeframe.HOUR)

      expect(first).toBeInstanceOf(Candle)
    })
  })

  describe('find con rango', () => {
    beforeEach(async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [
        candle(1000),
        candle(2000),
        candle(3000),
        candle(4000),
        candle(5000),
      ])
    })

    it('filtra por [from, to] inclusivo', async () => {
      expect(await repository.find(BTC_USDT, Timeframe.HOUR, { from: 2000, to: 4000 })).toEqual([
        candle(2000),
        candle(3000),
        candle(4000),
      ])
    })

    it('sin coincidencias devuelve []', async () => {
      expect(await repository.find(BTC_USDT, Timeframe.HOUR, { from: 9000, to: 10000 })).toEqual([])
    })

    it('un rango invertido lanza RangeError', async () => {
      await expect(
        repository.find(BTC_USDT, Timeframe.HOUR, { from: 4000, to: 1000 }),
      ).rejects.toThrow(RangeError)
    })
  })

  describe('aislamiento de claves', () => {
    it('BTC/1h, BTC/4h y ETH/1h son independientes', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000), candle(2000)])
      await repository.save(BTC_USDT, Timeframe.FOUR_HOURS, [candle(3000)])
      await repository.save(ETH_USDT, Timeframe.HOUR, [candle(4000)])

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([candle(1000), candle(2000)])
      expect(await repository.find(BTC_USDT, Timeframe.FOUR_HOURS)).toEqual([candle(3000)])
      expect(await repository.find(ETH_USDT, Timeframe.HOUR)).toEqual([candle(4000)])
    })

    it('persiste una entrada por vela con proveedor, par y timeframe en la clave', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000)])

      const records = await getAllRecords(factory)

      expect(records).toEqual([
        {
          provider: 'binance',
          instrument: 'BTC/USDT',
          timeframe: '1h',
          time: 1000,
          open: 1,
          high: 2,
          low: 0.5,
          close: 1.5,
          volume: 10,
        },
      ])
      expect(records[0]).not.toBeInstanceOf(Candle)
    })
  })

  describe('forProvider (aislamiento por proveedor de datos)', () => {
    it('cada vista ve solo sus velas y sus instrumentos', async () => {
      const bybit = repository.forProvider('bybit')
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000)])
      await bybit.save(BTC_USDT, Timeframe.HOUR, [candle(2000)])
      await bybit.save(ETH_USDT, Timeframe.HOUR, [candle(3000)])

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([candle(1000)])
      expect(await bybit.find(BTC_USDT, Timeframe.HOUR)).toEqual([candle(2000)])
      expect(await repository.listInstruments()).toEqual([BTC_USDT])
      expect(await bybit.listInstruments()).toEqual([BTC_USDT, ETH_USDT])
    })

    it('forProvider con el mismo proveedor devuelve la misma instancia', () => {
      expect(repository.forProvider('binance')).toBe(repository)
    })
  })

  describe('upgrade a v2 sin migración (D10)', () => {
    it('al abrir v2 se añaden los stores nuevos y el legado queda intacto y sin leer', async () => {
      await seedLegacyDatabase(factory)

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([])

      const database = await openMarketDatabase(factory)
      expect([...database.objectStoreNames].sort()).toEqual([
        CANDLES_STORE,
        CANDLES_BY_PROVIDER_STORE,
        'instruments',
      ])
      const legacy = await new Promise<unknown>((resolve, reject) => {
        const request = database
          .transaction(CANDLES_STORE, 'readonly')
          .objectStore(CANDLES_STORE)
          .get(['BTC/USDT', '1h', 1000])
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      database.close()
      expect(legacy).toMatchObject({ instrument: 'BTC/USDT', timeframe: '1h', time: 1000 })
    })
  })

  describe('count', () => {
    it('count es 0 sin datos y n tras guardar', async () => {
      expect(await repository.count(BTC_USDT, Timeframe.HOUR)).toBe(0)

      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000), candle(2000)])

      expect(await repository.count(BTC_USDT, Timeframe.HOUR)).toBe(2)
    })
  })

  describe('listados', () => {
    it('listInstruments devuelve los instrumentos con datos, ordenados', async () => {
      await repository.save(ETH_USDT, Timeframe.HOUR, [candle(1000)])
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(2000)])

      expect(await repository.listInstruments()).toEqual([BTC_USDT, ETH_USDT])
      expect(await new IndexedDbCandleRepository(new IDBFactory()).listInstruments()).toEqual([])
    })
  })

  describe('corrupción', () => {
    it('una entrada ilegible lanza CorruptedStorageError con name correcto', async () => {
      await putRaw(factory, {
        provider: 'binance',
        instrument: 'BTC/USDT',
        timeframe: '1h',
        time: 1000,
        open: 'no-numero',
        high: 2,
        low: 0.5,
        close: 1.5,
        volume: 10,
      })

      const error = await catchError(() => repository.find(BTC_USDT, Timeframe.HOUR))

      expect(error).toBeInstanceOf(CorruptedStorageError)
      expect((error as Error).name).toBe('CorruptedStorageError')
    })

    it('la vela inválida se descarta al guardar (mismo contrato que normalizeCandles)', async () => {
      // `save` recibe `Candle[]` por contrato de dominio; la defensa de
      // `normalizeCandles` cubre datos crudos que colasen por typing laxo.
      await repository.save(BTC_USDT, Timeframe.HOUR, [
        candle(1000),
        { time: 2000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 } as Candle,
        { time: 'no-time' } as unknown as Candle,
      ])

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([candle(1000), candle(2000)])
    })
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
