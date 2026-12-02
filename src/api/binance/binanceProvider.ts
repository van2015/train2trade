import { Candle } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { candleLimitForRange } from '@/api/candleRequest'
import { getJson, type FetchLike } from '@/api/http'
import { MarketDataError, type MarketDataProvider, type TimeRange } from '@/api/marketDataProvider'

const DEFAULT_BASE_URL = 'https://api.binance.com'

/** Tope de `/api/v3/klines`: Binance sirve como máximo 1000 velas por petición. */
const PAGE_SIZE = 1000

export interface BinanceProviderOptions {
  baseUrl?: string
  fetch?: FetchLike
}

/**
 * Velas contra la API pública de Binance (`/api/v3/klines`): los códigos de
 * `Timeframe` coinciden con sus intervalos; el catálogo viene de
 * `/api/v3/exchangeInfo`. Fallos → `MarketDataError`.
 */
export class BinanceProvider implements MarketDataProvider {
  readonly id = 'binance' as const
  readonly pageSize = PAGE_SIZE
  private readonly baseUrl: string
  private readonly fetchImpl: FetchLike

  constructor(options: BinanceProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
    this.fetchImpl = options.fetch ?? ((url) => fetch(url))
  }

  async getCandles(
    instrument: Instrument,
    timeframe: Timeframe,
    range?: TimeRange,
  ): Promise<readonly Candle[]> {
    const payload = await getJson(this.buildUrl(instrument, timeframe, range), {
      baseUrl: this.baseUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readErrorMessage,
    })

    if (!Array.isArray(payload)) {
      throw new MarketDataError('Se esperaba un array de velas', payload)
    }

    const candles = normalizeCandles(payload.map(toCandleFields))
    if (candles.length === 0 && payload.length > 0) {
      throw new MarketDataError('La respuesta no contiene velas válidas', payload)
    }
    return candles
  }

  /** Pares en `TRADING` de `exchangeInfo`; los no representables se descartan. */
  async listInstruments(): Promise<readonly Instrument[]> {
    const payload = await getJson(`${this.baseUrl}/api/v3/exchangeInfo`, {
      baseUrl: this.baseUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readErrorMessage,
    })

    const symbols = readSymbols(payload)
    const instruments: Instrument[] = []
    for (const entry of symbols) {
      if (entry === null || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      if (record.status !== 'TRADING') continue
      try {
        instruments.push(Instrument.of(record.baseAsset, record.quoteAsset))
      } catch {
        // Símbolo no representable como Instrument (p. ej. con guiones): se
        // descarta del catálogo en vez de romper el listado entero.
      }
    }
    return instruments
  }

  private buildUrl(instrument: Instrument, timeframe: Timeframe, range?: TimeRange): string {
    const from = range?.from
    const to = range?.to
    const limit =
      from !== undefined && to !== undefined
        ? candleLimitForRange(from, to, timeframe, this.pageSize)
        : this.pageSize

    const params = new URLSearchParams({
      symbol: instrument.exchangeSymbol,
      interval: timeframe.code,
      limit: String(limit),
    })
    if (from !== undefined) params.set('startTime', String(from))
    if (to !== undefined) params.set('endTime', String(to))

    return `${this.baseUrl}/api/v3/klines?${params.toString()}`
  }
}

/**
 * Fila de klines → campos de vela; `null` si la forma no es la esperada (la
 * descartará `normalizeCandles`).
 */
function toCandleFields(row: unknown): unknown {
  if (!Array.isArray(row) || row.length < 6) return null
  const [time, open, high, low, close, volume] = row
  return { time, open, high, low, close, volume }
}

/** `symbols` de `exchangeInfo`; `[]` o error según la forma recibida. */
function readSymbols(payload: unknown): unknown[] {
  if (payload !== null && typeof payload === 'object' && 'symbols' in payload) {
    const symbols = (payload as { symbols: unknown }).symbols
    if (Array.isArray(symbols)) return symbols
  }
  throw new MarketDataError('Se esperaba un objeto con un array "symbols"', payload)
}

/** `msg` del cuerpo de error de Binance (best effort); `''` si no lo trae. */
function readErrorMessage(body: unknown): string {
  if (body !== null && typeof body === 'object' && 'msg' in body) {
    const message = (body as { msg: unknown }).msg
    if (typeof message === 'string') return message
  }
  return ''
}
