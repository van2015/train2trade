import { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'
import { CorruptedStorageError } from '@/storage/errors'
import {
  INSTRUMENTS_STORE,
  openMarketDatabase,
  toPromise,
  transactionDone,
} from '@/storage/marketDatabase'

/** Catálogo persistido de un proveedor (timestamps Unix en ms). */
export interface StoredCatalog {
  /** Instrumentos en formato wire (`"BTC/USDT"`). */
  instruments: readonly string[]
  fetchedAt: number
}

/** Entrada en IndexedDB: el catálogo con su clave (`keyPath: 'provider'`). */
interface StoredCatalogRecord extends StoredCatalog {
  provider: ProviderId
}

/**
 * Catálogo de activos por proveedor en IndexedDB (mismo DB que las velas,
 * plan `multi-provider-plan.md` D3): una entrada por proveedor — los listados
 * son grandes (cientos de pares) y no cabrían cómodos en localStorage. Es la
 * capa «leer primero» del catálogo; el TTL vive en el hook que lo consume.
 * Una entrada ilegible → `CorruptedStorageError`.
 */
export class InstrumentCatalogRepository {
  private readonly factory: IDBFactory
  private database: Promise<IDBDatabase> | null = null

  constructor(factory: IDBFactory = globalThis.indexedDB) {
    this.factory = factory
  }

  /** Catálogo del proveedor, o `null` si nunca se guardó. */
  async get(provider: ProviderId): Promise<StoredCatalog | null> {
    const database = await this.open()
    const store = database.transaction(INSTRUMENTS_STORE, 'readonly').objectStore(INSTRUMENTS_STORE)
    const record = (await toPromise(store.get(provider))) as StoredCatalogRecord | undefined
    if (record === undefined) return null

    const key = `instruments:${provider}`
    if (!Array.isArray(record.instruments) || typeof record.fetchedAt !== 'number') {
      throw new CorruptedStorageError('la entrada guardada no es un catálogo válido', key)
    }
    return { instruments: record.instruments, fetchedAt: record.fetchedAt }
  }

  /** Guarda (sobrescribe) el catálogo del proveedor. `[]` es un guardado válido. */
  async save(
    provider: ProviderId,
    instruments: readonly Instrument[],
    fetchedAt: number,
  ): Promise<void> {
    const database = await this.open()
    const transaction = database.transaction(INSTRUMENTS_STORE, 'readwrite')
    const record: StoredCatalogRecord = {
      provider,
      instruments: instruments.map((instrument) => instrument.toString()),
      fetchedAt,
    }
    // Emisión síncrona antes de esperar (auto-commit tras el await).
    transaction.objectStore(INSTRUMENTS_STORE).put(record)
    await transactionDone(transaction)
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= openMarketDatabase(this.factory)
    return this.database
  }
}
