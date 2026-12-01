import { Candle, type CandleFields } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import type { CandleRange, CandleRepository } from '@/storage/candleRepository'
import { CorruptedStorageError } from '@/storage/errors'

/** Base de datos y almacén de velas en IndexedDB. */
export const CANDLES_DB_NAME = 'train2trade'
export const CANDLES_STORE = 'candles'

/** Entrada en IndexedDB: la vela con los campos de su clave compuesta. */
interface StoredCandle extends CandleFields {
  instrument: string
  timeframe: string
}

/**
 * Abre (creándola si hace falta) la base de velas. El repositorio cachea su
 * propia conexión; los tests la abren aparte para sembrar datos crudos.
 */
export function openCandlesDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(CANDLES_DB_NAME, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (database.objectStoreNames.contains(CANDLES_STORE)) return
      // Una entrada por vela bajo la clave compuesta `[instrumento, timeframe,
      // time]`: el orden primario es el del par por fechas — guardar es un
      // `put` (upsert, la nueva gana) sin reescribir la serie entera y las
      // consultas por par/rango son rangos de clave, sin índices extra.
      database.createObjectStore(CANDLES_STORE, { keyPath: ['instrument', 'timeframe', 'time'] })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () =>
      reject(
        new DOMException('La base de velas está bloqueada en otra pestaña', 'InvalidStateError'),
      )
  })
}

/**
 * Proveedor sobre IndexedDB con `IDBFactory` inyectado (el global en prod,
 * `fake-indexeddb` en tests): sin la cuota de 5 MB de localStorage. Una entrada
 * por vela en la clave compuesta `[instrumento, timeframe, time]`; una entrada
 * ilegible → `CorruptedStorageError`.
 */
export class IndexedDbCandleRepository implements CandleRepository {
  private readonly factory: IDBFactory
  private database: Promise<IDBDatabase> | null = null

  constructor(factory: IDBFactory = globalThis.indexedDB) {
    this.factory = factory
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
    const records = clean.map((candle) => storedCandleOf(instrument, timeframe, candle))
    const transaction = database.transaction(CANDLES_STORE, 'readwrite')
    const store = transaction.objectStore(CANDLES_STORE)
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
    const store = database.transaction(CANDLES_STORE, 'readonly').objectStore(CANDLES_STORE)
    const raw = (await toPromise(
      store.getAll(pairKeyRange(instrument, timeframe, from, to)),
    )) as StoredCandle[]

    // Mismo formato de clave que el proveedor local para que el mensaje sea
    // reconocible venga del proveedor que venga.
    const key = `candles:${instrument.toString()}:${timeframe.toString()}`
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
    const store = database.transaction(CANDLES_STORE, 'readonly').objectStore(CANDLES_STORE)
    return toPromise(store.count(pairKeyRange(instrument, timeframe)))
  }

  /** Instrumentos con datos almacenados, ordenados por `toString()`. */
  async listInstruments(): Promise<Instrument[]> {
    const database = await this.open()
    const symbols = new Set<string>()

    const request = database
      .transaction(CANDLES_STORE, 'readonly')
      .objectStore(CANDLES_STORE)
      .openKeyCursor()
    await new Promise<void>((resolve, reject) => {
      request.onsuccess = () => {
        const cursor = request.result
        if (cursor === null) {
          resolve()
          return
        }
        const key = cursor.key
        if (Array.isArray(key) && typeof key[0] === 'string') symbols.add(key[0])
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
    this.database ??= openCandlesDatabase(this.factory)
    return this.database
  }
}

/** Registro listo para `put`: la vela con los campos de su clave compuesta. */
function storedCandleOf(
  instrument: Instrument,
  timeframe: Timeframe,
  candle: Candle,
): StoredCandle {
  return {
    instrument: instrument.toString(),
    timeframe: timeframe.toString(),
    ...candle.toJSON(),
  }
}

/**
 * Rango de clave compuesta del par. Sin fechas, `[instrumento, timeframe]` como
 * límite inferior (cualquier vela del par lo supera) y `[instrumento, timeframe,
 * Infinity]` como superior: las claves de otros timeframes caen fuera.
 */
function pairKeyRange(
  instrument: Instrument,
  timeframe: Timeframe,
  from?: number,
  to?: number,
): IDBKeyRange {
  const base = [instrument.toString(), timeframe.toString()]
  if (from !== undefined && to !== undefined) {
    return IDBKeyRange.bound([...base, from], [...base, to])
  }
  if (from !== undefined) return IDBKeyRange.lowerBound([...base, from])
  if (to !== undefined) return IDBKeyRange.upperBound([...base, to])
  return IDBKeyRange.bound(base, [...base, Infinity])
}

/** Espera el resultado de una petición de IndexedDB. */
function toPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Espera el cierre de la transacción (no solo de la petición): un fallo de
 * cualquier `put` — p. ej. la cuota — aborta y se propaga con su error.
 */
function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () =>
      reject(transaction.error ?? new DOMException('Transacción abortada', 'AbortError'))
  })
}
