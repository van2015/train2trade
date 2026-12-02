import { Candle } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { DEFAULT_PROVIDER, type ProviderId } from '@/domain/providers/providerId'
import type { CandleRange, CandleRepository } from '@/storage/candleRepository'
import { CorruptedStorageError } from '@/storage/errors'
import { parseStoredJson, prefixedKeys } from '@/storage/store'

/** Prefijo de claves (deja espacio para otros repos en el mismo Storage). */
const KEY_PREFIX = 'candles:'

/**
 * Proveedor sobre `Storage` (localStorage en prod, doble en memoria en tests).
 * Clave `candles:{proveedor}:{instrumento}:{tf}`; una clave sin segmento de
 * proveedor es legado y **no se lee** (plan `multi-provider-plan.md`, D10).
 * Corrupta → `CorruptedStorageError`. Es el proveedor histórico: su cuota es
 * la que motivó el proveedor IndexedDB.
 */
export class StorageCandleRepository implements CandleRepository {
  private readonly storage: Storage
  private readonly provider: ProviderId

  constructor(storage: Storage, provider: ProviderId = DEFAULT_PROVIDER) {
    this.storage = storage
    this.provider = provider
  }

  /** Vista acotada a `provider`; misma instancia si ya es el de esta vista. */
  forProvider(provider: ProviderId): CandleRepository {
    if (provider === this.provider) return this
    return new StorageCandleRepository(this.storage, provider)
  }

  /** Mergea velas en la clave: dedupe (gana la nueva) + orden ascendente. `[]` es no-op. */
  async save(
    instrument: Instrument,
    timeframe: Timeframe,
    candles: readonly Candle[],
  ): Promise<void> {
    if (candles.length === 0) return

    const key = this.keyOf(instrument, timeframe)
    const merged = normalizeCandles([...this.read(key), ...candles])
    this.storage.setItem(key, JSON.stringify(merged))
  }

  /** Velas en `range` inclusivo, ascendentes; `from > to` → `RangeError`. */
  async find(instrument: Instrument, timeframe: Timeframe, range?: CandleRange): Promise<Candle[]> {
    const from = range?.from
    const to = range?.to
    if (from !== undefined && to !== undefined && from > to) {
      throw new RangeError('Rango de fechas inválido: from no puede ser mayor que to')
    }

    const candles = this.read(this.keyOf(instrument, timeframe))
    if (from === undefined && to === undefined) return candles

    return candles.filter(
      (candle) =>
        (from === undefined || candle.time >= from) && (to === undefined || candle.time <= to),
    )
  }

  /** Número de velas almacenadas para esa clave (0 si no existe). */
  async count(instrument: Instrument, timeframe: Timeframe): Promise<number> {
    return this.read(this.keyOf(instrument, timeframe)).length
  }

  /** Instrumentos con datos de este proveedor, ordenados por `toString()`. */
  async listInstruments(): Promise<Instrument[]> {
    const symbols = new Set<string>()

    for (const key of prefixedKeys(this.storage, KEY_PREFIX)) {
      // `{proveedor}:{instrumento}:{tf}`: tres segmentos exactamente (ni el
      // instrumento ni el timeframe contienen `:`). Las claves legadas de dos
      // segmentos no son de este esquema y se ignoran (D10).
      const segments = key.slice(KEY_PREFIX.length).split(':')
      if (segments.length !== 3) continue
      const [provider, symbol] = segments
      if (provider !== this.provider || symbol === undefined) continue
      try {
        symbols.add(Instrument.from(symbol).toString())
      } catch {
        // Clave con nuestro prefijo pero símbolo inválido: no es datos de velas.
      }
    }

    return [...symbols].map((symbol) => Instrument.from(symbol)).sort((a, b) => this.bySymbol(a, b))
  }

  private read(key: string): Candle[] {
    const raw = this.storage.getItem(key)
    if (raw === null) return []

    const parsed = parseStoredJson(raw, key)

    if (!Array.isArray(parsed)) {
      throw new CorruptedStorageError('se esperaba un array de velas', key, parsed)
    }

    try {
      return parsed.map((item) => Candle.from(item))
    } catch (error) {
      throw new CorruptedStorageError('el array contiene velas inválidas', key, error)
    }
  }

  private keyOf(instrument: Instrument, timeframe: Timeframe): string {
    return `${KEY_PREFIX}${this.provider}:${instrument.toString()}:${timeframe.toString()}`
  }

  private bySymbol(a: Instrument, b: Instrument): number {
    return a.toString() < b.toString() ? -1 : 1
  }
}
