import type { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import type { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'

// Compartido con los dos proveedores (y con el repositorio de experimentos,
// Fase 6): la definición vive en `storage/errors`.
export { CorruptedStorageError } from '@/storage/errors'

/** Rango de consulta por timestamps Unix en ms (ambos límites inclusivos). */
export interface CandleRange {
  from?: number
  to?: number
}

/** Proveedores de almacenamiento de velas (elegible en la UI, `candleStoreChoice`). */
export type CandleStoreId = 'storage' | 'indexeddb'

/**
 * Contrato del repositorio de velas con dos proveedores intercambiables:
 * `StorageCandleRepository` (localStorage) e `IndexedDbCandleRepository`
 * (IndexedDB, sin límite de cuota práctica). Es **asíncrono** porque IndexedDB
 * lo es; el proveedor de `Storage` lo cumple con operaciones síncronas.
 *
 * Las series están **claveadas por proveedor de datos** (plan
 * `multi-provider-plan.md`): una vista acotada se obtiene con `forProvider` y
 * sus métodos operan solo sobre ese proveedor.
 */
export interface CandleRepository {
  /** Guarda velas del par (upsert: ante una vela repetida gana la nueva). `[]` es no-op. */
  save(instrument: Instrument, timeframe: Timeframe, candles: readonly Candle[]): Promise<void>
  /** Velas en `range` inclusivo, ascendentes; `from > to` → `RangeError`. */
  find(instrument: Instrument, timeframe: Timeframe, range?: CandleRange): Promise<Candle[]>
  /** Número de velas almacenadas para ese par (0 si no existe). */
  count(instrument: Instrument, timeframe: Timeframe): Promise<number>
  /** Instrumentos con datos almacenados de **este proveedor**, ordenados por `toString()`. */
  listInstruments(): Promise<Instrument[]>
  /**
   * Vista del repositorio acotada a un proveedor de datos (misma forma, misma
   * clave subyacente). Es el único modo de elegir proveedor: los llamantes
   * reciben ya la vista y no cambian de firma.
   */
  forProvider(provider: ProviderId): CandleRepository
}
