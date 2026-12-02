import { Candle, type CandleFields } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { DEFAULT_PROVIDER, type ProviderId } from '@/domain/providers/providerId'
import type { CandleRange, CandleRepository } from '@/storage/candleRepository'
import { CorruptedStorageError } from '@/storage/errors'
import {
  CANDLES_BY_PROVIDER_STORE,
  openMarketDatabase,
  toPromise,
  transactionDone,
} from '@/storage/marketDatabase'

/** Entrada en IndexedDB: la vela con los campos de su clave compuesta. */
interface StoredCandle extends CandleFields {
  provider: ProviderId
  instrument: string
  timeframe: string
}

/**
 * Proveedor sobre IndexedDB con `IDBFactory` inyectado (el global en prod,
 * `fake-indexeddb` en tests): sin la cuota de 5 MB de localStorage. Una entrada
 * por vela en la clave compuesta `[proveedor, instrumento, timeframe, time]`
 * (store v2; el legado `candles` no se lee, D10); una entrada ilegible →
 * `CorruptedStorageError`.
 */
export class IndexedDbCandleRepository implements CandleRepository {
  private readonly factory: IDBFactory
  private readonly provider: ProviderId
  private database: Promise<IDBDatabase> | null = null

  constructor(factory: IDBFactory = globalThis.indexedDB, provider: ProviderId = DEFAULT_PROVIDER) {
    this.factory = factory
    this.provider = provider
  }

  /** Vista acotada a `provider`; misma instancia si ya es el de esta vista. */
  forProvider(provider: ProviderId): CandleRepository {
    if (provider === this.provider) return this
    return new IndexedDbCandleRepository(this.factory, provider)
  }

  /** Guarda velas del par (upsert: ante una vela repetida gana la nueva). `[]` es no-op. */
  async save(
    instrument: Instrument,
    timeframe: Timeframe,
    candles: readonly Candle[],
  ): Promise<void> {
    if (candles.length === 0) return
    const clean = normalizeCandles([...candles])
    if (clean.length === 0) return

    const database = await this.open()
    const records = clean.map((candle) =>
      storedCandleOf(this.provider, instrument, timeframe, candle),
    )
    const transaction = database.transaction(CANDLES_BY_PROVIDER_STORE, 'readwrite')
    const store = transaction.objectStore(CANDLES_BY_PROVIDER_STORE)
    // Emisión síncrona antes de esperar: si se emitiera tras un await la
    // transacción ya se habría auto-committeado. Las claves son válidas por
    // construcción (time finito, instrumento/timeframe canónicos).
    for (const record of records) store.put(record)
    await transactionDone(transaction)
  }

  /** Velas en `range` inclusivo, ascendentes; `from > to` → `RangeError`. */
  async find(instrument: Instrument, timeframe: Timeframe, range?: CandleRange): Promise<Candle[]> {
    const from = range?.from
    const to = range?.to
    if (from !== undefined && to !== undefined && from > to) {
      throw new RangeError('Rango de fechas inválido: from no puede ser mayor que to')
    }

    const database = await this.open()
    const store = database
      .transaction(CANDLES_BY_PROVIDER_STORE, 'readonly')
      .objectStore(CANDLES_BY_PROVIDER_STORE)
    const raw = (await toPromise(
      store.getAll(pairKeyRange(this.provider, instrument, timeframe, from, to)),
    )) as StoredCandle[]

    // Mismo formato de clave que el proveedor local para que el mensaje sea
    // reconocible venga del proveedor que venga.
    const key = `candles:${this.provider}:${instrument.toString()}:${timeframe.toString()}`
    return raw.map((item) => {
      try {
        return Candle.from(item)
      } catch (error) {
        throw new CorruptedStorageError('la entrada guardada no es una vela válida', key, error)
      }
    })
  }

  /** Número de velas almacenadas para ese par (0 si no existe). */
  async count(instrument: Instrument, timeframe: Timeframe): Promise<number> {
    const database = await this.open()
    const store = database
      .transaction(CANDLES_BY_PROVIDER_STORE, 'readonly')
      .objectStore(CANDLES_BY_PROVIDER_STORE)
    return toPromise(store.count(pairKeyRange(this.provider, instrument, timeframe)))
  }

  /** Instrumentos con datos de este proveedor, ordenados por `toString()`. */
  async listInstruments(): Promise<Instrument[]> {
    const database = await this.open()
    const symbols = new Set<string>()

    const request = database
      .transaction(CANDLES_BY_PROVIDER_STORE, 'readonly')
      .objectStore(CANDLES_BY_PROVIDER_STORE)
      .openKeyCursor()
    await new Promise<void>((resolve, reject) => {
      request.onsuccess = () => {
        const cursor = request.result
        if (cursor === null) {
          resolve()
          return
        }
        // Clave `[proveedor, instrumento, …]`: solo los del proveedor de la vista.
        const key = cursor.key
        if (Array.isArray(key) && key[0] === this.provider && typeof key[1] === 'string') {
          symbols.add(key[1])
        }
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
    })

    const instruments: Instrument[] = []
    for (const symbol of symbols) {
      try {
        instruments.push(Instrument.from(symbol))
      } catch {
        // Clave con forma rara: no describe un instrumento legible.
      }
    }
    return instruments.sort((a, b) => (a.toString() < b.toString() ? -1 : 1))
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= openMarketDatabase(this.factory)
    return this.database
  }
}

/** Registro listo para `put`: la vela con los campos de su clave compuesta. */
function storedCandleOf(
  provider: ProviderId,
  instrument: Instrument,
  timeframe: Timeframe,
  candle: Candle,
): StoredCandle {
  return {
    provider,
    instrument: instrument.toString(),
    timeframe: timeframe.toString(),
    ...candle.toJSON(),
  }
}

/**
 * Rango de clave compuesta del par. Sin fechas, `[proveedor, instrumento,
 * timeframe]` como límite inferior (cualquier vela del par lo supera) y el
 * mismo con `Infinity` como superior: las claves de otros timeframes (u otros
 * proveedores, por ir primero) caen fuera.
 */
function pairKeyRange(
  provider: ProviderId,
  instrument: Instrument,
  timeframe: Timeframe,
  from?: number,
  to?: number,
): IDBKeyRange {
  const base = [provider, instrument.toString(), timeframe.toString()]
  if (from !== undefined && to !== undefined) {
    return IDBKeyRange.bound([...base, from], [...base, to])
  }
  if (from !== undefined) return IDBKeyRange.lowerBound([...base, from])
  if (to !== undefined) return IDBKeyRange.upperBound([...base, to])
  return IDBKeyRange.bound(base, [...base, Infinity])
}
