import { Candle } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe, type TimeframeCode } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { getJson, type FetchLike } from '@/api/http'
import { MarketDataError, type MarketDataProvider, type TimeRange } from '@/api/marketDataProvider'

/**
 * Host de velas: la spec (OAS 3.1) declara `rest.simplefx.com`, pero ahí
 * `/api/v3/candles` responde **404** — verificado en vivo (2026-12-23); las
 * velas viven en `candles-core` y el catálogo en `simplefx.com` (plan
 * `simplefx-provider-plan.md`, D3).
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

export interface SimpleFXProviderOptions {
  /** Host de velas (por defecto `candles-core`; la spec cita otro: D3). */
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

/**
 * Velas contra la API pública v3 de SimpleFX (`/api/v3/candles`) y catálogo
 * desde `utils/instruments.json`. Las respuestas de velas envuelven el
 * resultado en `{ data, code, message }` (`code === 200` = éxito) y traen
 * `{ time, open, high, low, close, size }` con el tiempo en **segundos** y el
 * volumen en `size`; el catálogo es un mapa `id → { symbol, priceCurrency, … }`
 * sin envoltorio. **No implementa `streamCandles`**: el único WS público emite
 * quotes bid/ask, no velas (plan `simplefx-provider-plan.md`, D9). Fallos →
 * `MarketDataError`.
 */
export class SimpleFXProvider implements MarketDataProvider {
  readonly id = 'simplefx' as const
  readonly pageSize = PAGE_SIZE
  private readonly baseUrl: string
  private readonly instrumentsUrl: string
  private readonly fetchImpl: FetchLike

  constructor(options: SimpleFXProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
    this.instrumentsUrl = options.instrumentsUrl ?? DEFAULT_INSTRUMENTS_URL
    this.fetchImpl = options.fetch ?? ((url) => fetch(url))
  }

  async getCandles(
    instrument: Instrument,
    timeframe: Timeframe,
    range?: TimeRange,
  ): Promise<readonly Candle[]> {
    // La API no admite `limit`: el tope lo impone ella (`countLimit`) y el
    // troceado lo decide `windowFetch` con `pageSize`.
    const params = new URLSearchParams({
      symbol: instrument.exchangeSymbol,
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

  /**
   * Catálogo de `instruments.json` (1042 entradas): `base/quote` se deriva de
   * `symbol` + `priceCurrency` solo cuando el símbolo termina en la monizada
   * (113: FX, crypto, metales); el resto —stocks/CFDs con punto— se descarta.
   */
  async listInstruments(): Promise<readonly Instrument[]> {
    const payload = await getJson(this.instrumentsUrl, {
      baseUrl: this.instrumentsUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readMessage,
    })
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new MarketDataError('Se esperaba un catálogo de instrumentos', payload)
    }

    const instruments: Instrument[] = []
    for (const entry of Object.values(payload as Record<string, unknown>)) {
      if (entry === null || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      const symbol = record.symbol
      const quote = record.priceCurrency
      if (typeof symbol !== 'string' || typeof quote !== 'string') continue
      if (quote === '' || !symbol.endsWith(quote) || symbol.length === quote.length) continue
      try {
        instruments.push(Instrument.of(symbol.slice(0, symbol.length - quote.length), quote))
      } catch {
        // Símbolo no representable como Instrument: se descarta del catálogo.
      }
    }
    return instruments
  }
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
