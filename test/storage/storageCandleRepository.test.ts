import { beforeEach, describe, expect, it } from 'vitest'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { CorruptedStorageError } from '@/storage/candleRepository'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { MemoryStorage } from '../support/memoryStorage'

function candle(time: number, close = 1.5): Candle {
  return Candle.from({ time, open: 1, high: 2, low: 0.5, close, volume: 10 })
}

const BTC_USDT = Instrument.of('BTC', 'USDT')
const ETH_USDT = Instrument.of('ETH', 'USDT')
const BTC_KEY = 'candles:binance:BTC/USDT:1h'

let storage: MemoryStorage
let repository: StorageCandleRepository

describe('StorageCandleRepository', () => {
  beforeEach(() => {
    storage = new MemoryStorage()
    repository = new StorageCandleRepository(storage)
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

    it('save([]) es no-op: no crea clave y count es 0', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [])

      expect(await repository.count(BTC_USDT, Timeframe.HOUR)).toBe(0)
      expect(await repository.listInstruments()).toEqual([])
    })

    it('persiste entre instancias sobre el mismo storage', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000)])
      const other = new StorageCandleRepository(storage)

      expect(await other.find(BTC_USDT, Timeframe.HOUR)).toEqual([candle(1000)])
    })

    it('find devuelve instancias de Candle revividas, no JSON crudo', async () => {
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

    it('persiste como JSON plano bajo la clave de proveedor, instrumento y timeframe', async () => {
      await repository.save(BTC_USDT, Timeframe.HOUR, [candle(1000)])
      const raw = storage.getItem(BTC_KEY)

      expect(raw).not.toBeNull()
      const parsed = JSON.parse(raw ?? 'null')
      expect(parsed).toEqual([{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }])
      expect(parsed[0]).not.toBeInstanceOf(Candle)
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
      expect(storage.getItem('candles:bybit:BTC/USDT:1h')).not.toBeNull()
    })

    it('forProvider con el mismo proveedor devuelve la misma instancia', () => {
      expect(repository.forProvider('binance')).toBe(repository)
    })

    it('una clave legada sin proveedor no se lee (D10: sin migración)', async () => {
      storage.setItem('candles:BTC/USDT:1h', JSON.stringify([candle(1000)]))

      expect(await repository.find(BTC_USDT, Timeframe.HOUR)).toEqual([])
      expect(await repository.count(BTC_USDT, Timeframe.HOUR)).toBe(0)
      expect(await repository.listInstruments()).toEqual([])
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
      expect(await new StorageCandleRepository(new MemoryStorage()).listInstruments()).toEqual([])
    })
  })

  describe('corrupción', () => {
    it('JSON inválido lanza CorruptedStorageError con name correcto', async () => {
      storage.setItem(BTC_KEY, '{no es json')

      const error = await catchError(() => repository.find(BTC_USDT, Timeframe.HOUR))

      expect(error).toBeInstanceOf(CorruptedStorageError)
      expect((error as Error).name).toBe('CorruptedStorageError')
    })

    it('JSON válido con velas inválidas lanza CorruptedStorageError', async () => {
      storage.setItem(BTC_KEY, JSON.stringify([{ time: 'not_a_time' }]))

      await expect(repository.find(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(CorruptedStorageError)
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
