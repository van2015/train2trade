import { Candle } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe, type TimeframeCode } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { getJson, type FetchLike } from '@/api/http'
import { MarketDataError, type MarketDataProvider, type TimeRange } from '@/api/marketDataProvider'

/**
 * Host de velas por defecto: la spec (OAS 3.1) declara `rest.simplefx.com`, pero
 * ahí `/api/v3/candles` responde **404** — verificado en vivo (2026-12-23). Su
 * CORS solo permite `http://localhost:*` y dominios SimpleFX, así que en
 * producción se sustituye por un proxy same-origin con
 * `VITE_SIMPLEFX_BASE_URL` (plan `simplefx-catalog-cors-plan.md`, D5/D6).
 */
const DEFAULT_BASE_URL = 'https://candles-core.simplefx.com'
const DEFAULT_INSTRUMENTS_URL = 'https://simplefx.com/utils/instruments.json'

/** `GET /api/v3/candles/countLimit` → 10000 (verificado en vivo 2026-12-23). */
const PAGE_SIZE = 10000

/** `code` de éxito del envoltorio de la API v3. */
const OK_CODE = 200

/** Códigos `Timeframe` → `cPeriod` en segundos (enum `CandlePeriods` de la spec). */
const CANDLE_PERIODS: Record<TimeframeCode, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
}

/** URL base por defecto: proxy same-origin en producción, host directo en local (D5). */
function defaultBaseUrl(): string {
  const configured = import.meta.env.VITE_SIMPLEFX_BASE_URL
  return configured === undefined || configured === '' ? DEFAULT_BASE_URL : configured
}

export interface SimpleFXProviderOptions {
  /** Host de velas (por defecto `candles-core` o `VITE_SIMPLEFX_BASE_URL`: D5). */
  baseUrl?: string
  /** URL del catálogo, que **no** lleva envoltorio `{data, code}`. */
  instrumentsUrl?: string
  fetch?: FetchLike
  /**
   * Aceptada y **no usada**: los endpoints de datos de SimpleFX son públicos
   * (`security: []` en la spec; verificado en vivo 2026-12-23). El campo
   * existe para el inyectado genérico del registro de proveedores.
   */
  apiKey?: string
}

/** Catálogo leído: instrumentos representables + mapa `BASE/QUOTE → symbol`. */
interface Catalog {
  instruments: readonly Instrument[]
  symbols: Map<string, string>
}

/**
 * Velas contra la API pública v3 de SimpleFX (`/api/v3/candles`) y catálogo
 * desde `utils/instruments.json`. Las respuestas de velas envuelven el
 * resultado en `{ data, code, message }` (`code === 200` = éxito) y traen
 * `{ time, open, high, low, close, size }` con el tiempo en **segundos** y el
 * volumen en `size`; el catálogo es un mapa `id → { symbol, priceCurrency, … }`
 * sin envoltorio.
 *
 * El symbol de un instrumento **no siempre** es `base + quote` (las acciones
 * son `BAC.US`, los índices `US30`), así que `getCandles` usa el mapa del
 * catálogo cuando la respuesta directa sale vacía (una sola lectura por
 * instancia; D3/D4 del plan). **No implementa `streamCandles`**: el único WS
 * público emite quotes bid/ask, no velas (D9). Fallos → `MarketDataError`.
 */
export class SimpleFXProvider implements MarketDataProvider {
  readonly id = 'simplefx' as const
  readonly pageSize = PAGE_SIZE
  private readonly baseUrl: string
  private readonly instrumentsUrl: string
  private readonly fetchImpl: FetchLike
  /** `instruments.json` crudo: una sola petición por instancia (compartida en vuelo). */
  private catalogRequest: Promise<unknown> | null = null
  /** Catálogo ya parseado; `null` mientras no haya leído. */
  private catalog: Catalog | null = null

  constructor(options: SimpleFXProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? defaultBaseUrl()
    this.instrumentsUrl = options.instrumentsUrl ?? DEFAULT_INSTRUMENTS_URL
    this.fetchImpl = options.fetch ?? ((url) => fetch(url))
  }

  async getCandles(
    instrument: Instrument,
    timeframe: Timeframe,
    range?: TimeRange,
  ): Promise<readonly Candle[]> {
    const direct = instrument.exchangeSymbol
    const candles = await this.requestCandles(direct, timeframe, range)
    if (candles.length > 0) return candles

    // Respuesta vacía: puede ser un symbol no derivable de `base + quote`
    // (`BAC.US`, `US30`) ⇒ se reintenta una vez con el del catálogo.
    const mapped = await this.symbolFromCatalog(instrument)
    if (mapped === null || mapped === direct) return candles
    return this.requestCandles(mapped, timeframe, range)
  }

  /** Catálogo completo (acciones, índices, forex, crypto…); los no representables se descartan. */
  async listInstruments(): Promise<readonly Instrument[]> {
    return this.parseCatalog(await this.requestCatalog()).instruments
  }

  private async requestCandles(
    symbol: string,
    timeframe: Timeframe,
    range?: TimeRange,
  ): Promise<readonly Candle[]> {
    // La API no admite `limit`: el tope lo impone ella (`countLimit`) y el
    // troceado lo decide `windowFetch` con `pageSize`.
    const params = new URLSearchParams({
      symbol,
      cPeriod: String(CANDLE_PERIODS[timeframe.code]),
    })
    if (range?.from !== undefined) params.set('timeFrom', String(Math.floor(range.from / 1000)))
    if (range?.to !== undefined) params.set('timeTo', String(Math.floor(range.to / 1000)))

    const payload = await getJson(`${this.baseUrl}/api/v3/candles?${params.toString()}`, {
      baseUrl: this.baseUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readMessage,
    })
    const list = readData(payload)

    if (!Array.isArray(list)) {
      throw new MarketDataError('Se esperaba un array de velas', list)
    }
    const candles = normalizeCandles(list.map(toCandleFields))
    if (candles.length === 0 && list.length > 0) {
      throw new MarketDataError('La respuesta no contiene velas válidas', payload)
    }
    return candles
  }

  /** Payload de `instruments.json`: una sola petición por instancia (D4). */
  private requestCatalog(): Promise<unknown> {
    return (this.catalogRequest ??= getJson(this.instrumentsUrl, {
      baseUrl: this.instrumentsUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readMessage,
    }))
  }

  private parseCatalog(payload: unknown): Catalog {
    return (this.catalog ??= readCatalog(payload))
  }

  /**
   * Symbol del catálogo para un instrumento; `null` si no está o el catálogo
   * falla — en ese caso la descarga sigue con el fallback (`base + quote`).
   */
  private async symbolFromCatalog(instrument: Instrument): Promise<string | null> {
    try {
      return (
        this.parseCatalog(await this.requestCatalog()).symbols.get(instrument.toString()) ?? null
      )
    } catch {
      return null
    }
  }
}

/**
 * `instruments.json` → instrumentos + mapa `BASE/QUOTE → symbol`.
 *
 * Codificación (plan `simplefx-catalog-cors-plan.md`, D2):
 *
 * - **Regla A** — el symbol termina en `priceCurrency` (forex, crypto, metales):
 *   forma canónica `base + quote` (`BTCUSD` → `BTC/USD`), que es además la que
 *   se usa como fallback en `getCandles`.
 * - **Regla B** — el resto (acciones, índices, ETF, commodities): se quita el
 *   sufijo `.MERCADO` (`BAC.US` → `BAC/USD`) o se usa el symbol entero si no
 *   lo tiene (`US30` → `US30/USD`).
 * - **Colisión**: si dos symbols codifican igual (`A.US` y `AUSD` → `A/USD`),
 *   gana la **forma canónica** (regla A) y la otra se descarta del mapa.
 */
function readCatalog(payload: unknown): Catalog {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new MarketDataError('Se esperaba un catálogo de instrumentos', payload)
  }

  const instruments: Instrument[] = []
  const symbols = new Map<string, string>()
  const canonical = new Set<string>()

  for (const entry of Object.values(payload as Record<string, unknown>)) {
    if (entry === null || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const symbol = record.symbol
    const quote = record.priceCurrency
    if (typeof symbol !== 'string' || typeof quote !== 'string') continue
    const parts = splitSymbol(symbol, quote)
    if (parts === null) continue

    let instrument: Instrument
    try {
      instrument = Instrument.of(parts[0], parts[1])
    } catch {
      // Símbolo no representable como Instrument: se descarta del catálogo.
      continue
    }

    const key = instrument.toString()
    const fromPair = symbol.endsWith(quote)
    if (!symbols.has(key)) {
      symbols.set(key, symbol)
      if (fromPair) canonical.add(key)
      instruments.push(instrument)
      continue
    }
    // Colisión: la forma canónica sustituye a la derivada (nunca al revés).
    if (fromPair && !canonical.has(key)) {
      symbols.set(key, symbol)
      canonical.add(key)
    }
  }

  return { instruments, symbols }
}

/**
 * `symbol` + `priceCurrency` → `[base, quote]`; `null` si no hay forma
 * representable (reglas A y B de `readCatalog`).
 */
function splitSymbol(symbol: string, quote: string): [string, string] | null {
  if (quote === '') return null
  if (symbol.endsWith(quote)) {
    const base = symbol.slice(0, symbol.length - quote.length)
    return base === '' ? null : [base, quote]
  }
  const dot = symbol.indexOf('.')
  const base = dot > 0 ? symbol.slice(0, dot) : symbol
  return base === '' ? null : [base, quote]
}

/**
 * Envoltorio de velas con `code` comprobado; lanza `MarketDataError` si no es
 * el de éxito (los HTTP de error ya traduce `getJson`).
 */
function readData(payload: unknown): unknown {
  if (payload === null || typeof payload !== 'object') {
    throw new MarketDataError('Se esperaba un objeto de respuesta', payload)
  }
  const record = payload as Record<string, unknown>
  if (record.code !== OK_CODE) {
    throw new MarketDataError(`El exchange respondió un error: ${readMessage(payload)}`, payload)
  }
  return record.data
}

/** `message` del cuerpo de SimpleFX (best effort); `''` si no lo trae. */
function readMessage(body: unknown): string {
  if (body !== null && typeof body === 'object' && 'message' in body) {
    const message = (body as { message: unknown }).message
    if (typeof message === 'string') return message
  }
  return ''
}

/**
 * Fila `CandleModel` → campos de vela con el tiempo en **segundos → ms** y el
 * volumen en `size`; `null` si la forma no es la esperada (la descartará
 * `normalizeCandles`).
 */
function toCandleFields(row: unknown): unknown {
  if (row === null || typeof row !== 'object') return null
  const record = row as Record<string, unknown>
  const rawTime = record.time
  if (typeof rawTime !== 'number' && typeof rawTime !== 'string') return null
  const seconds = typeof rawTime === 'number' ? rawTime : Number(rawTime)
  if (!Number.isFinite(seconds)) return null
  return {
    time: seconds * 1000,
    open: record.open,
    high: record.high,
    low: record.low,
    close: record.close,
    volume: record.size,
  }
}
