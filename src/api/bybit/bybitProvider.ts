import { Candle } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe, type TimeframeCode } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { candleLimitForRange } from '@/api/candleRequest'
import { getJson, type FetchLike } from '@/api/http'
import { MarketDataError, type MarketDataProvider, type TimeRange } from '@/api/marketDataProvider'

const DEFAULT_BASE_URL = 'https://api.bybit.com'

/** Tope de `/v5/market/kline`: Bybit sirve como máximo 1000 velas por petición. */
const PAGE_SIZE = 1000

/** Códigos `Timeframe` → intervalo V5 de Bybit (los de mayor granularidad no existen). */
const INTERVALS: Record<TimeframeCode, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
}

/** Tope de páginas del catálogo (defensa contra un cursor que nunca termina). */
const MAX_CATALOG_PAGES = 50

export interface BybitProviderOptions {
  baseUrl?: string
  fetch?: FetchLike
}

/**
 * Velas contra la API pública V5 de Bybit (`/v5/market/kline`, categoría
 * `spot`) y catálogo desde `/v5/market/instruments-info`. Sus respuestas
 * envuelven el resultado en `retCode`/`result` y las velas llegan **de más
 * reciente a más antigua** — se invierten antes de `normalizeCandles`.
 * Fallos → `MarketDataError`.
 */
export class BybitProvider implements MarketDataProvider {
  readonly id = 'bybit' as const
  readonly pageSize = PAGE_SIZE
  private readonly baseUrl: string
  private readonly fetchImpl: FetchLike

  constructor(options: BybitProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
    this.fetchImpl = options.fetch ?? ((url) => fetch(url))
  }

  async getCandles(
    instrument: Instrument,
    timeframe: Timeframe,
    range?: TimeRange,
  ): Promise<readonly Candle[]> {
    const from = range?.from
    const to = range?.to
    const limit =
      from !== undefined && to !== undefined
        ? candleLimitForRange(from, to, timeframe, this.pageSize)
        : this.pageSize

    const params = new URLSearchParams({
      category: 'spot',
      symbol: instrument.exchangeSymbol,
      interval: INTERVALS[timeframe.code],
      limit: String(limit),
    })
    if (from !== undefined) params.set('start', String(from))
    if (to !== undefined) params.set('end', String(to))

    const payload = await getJson(`${this.baseUrl}/v5/market/kline?${params.toString()}`, {
      baseUrl: this.baseUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readRetMsg,
    })
    const result = readResult(payload)

    const list = result.list
    if (list === undefined) {
      throw new MarketDataError('La respuesta no trae "list" de velas', payload)
    }
    if (!Array.isArray(list)) {
      throw new MarketDataError('Se esperaba un array de velas', list)
    }

    // Bybit devuelve las velas de más reciente a más antigua.
    const candles = normalizeCandles([...list].reverse().map(toCandleFields))
    if (candles.length === 0 && list.length > 0) {
      throw new MarketDataError('La respuesta no contiene velas válidas', payload)
    }
    return candles
  }

  /** Pares spot en `Trading` de `instruments-info`, paginados con `cursor`. */
  async listInstruments(): Promise<readonly Instrument[]> {
    const instruments: Instrument[] = []
    let cursor: string | undefined

    for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
      const params = new URLSearchParams({ category: 'spot', limit: String(PAGE_SIZE) })
      if (cursor !== undefined) params.set('cursor', cursor)

      const payload = await getJson(
        `${this.baseUrl}/v5/market/instruments-info?${params.toString()}`,
        {
          baseUrl: this.baseUrl,
          fetch: this.fetchImpl,
          describeErrorBody: readRetMsg,
        },
      )
      const result = readResult(payload)

      const list = result.list
      if (!Array.isArray(list)) {
        throw new MarketDataError('Se esperaba un array de instrumentos', list)
      }
      for (const entry of list) {
        if (entry === null || typeof entry !== 'object') continue
        const record = entry as Record<string, unknown>
        if (record.status !== 'Trading') continue
        try {
          instruments.push(Instrument.of(record.baseCoin, record.quoteCoin))
        } catch {
          // Símbolo no representable como Instrument: se descarta del catálogo.
        }
      }

      const next = result.nextPageCursor
      if (typeof next !== 'string' || next === '') return instruments
      cursor = next
    }

    throw new MarketDataError(`El catálogo no terminó en ${MAX_CATALOG_PAGES} páginas`)
  }
}

/**
 * `result` de una respuesta V5; `retCode ≠ 0` → `MarketDataError` con el
 * `retMsg` (los HTTP de error ya traduce `getJson` con el mismo detalle).
 */
function readResult(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== 'object') {
    throw new MarketDataError('Se esperaba un objeto de respuesta', payload)
  }
  const record = payload as Record<string, unknown>
  if (record.retCode !== 0) {
    throw new MarketDataError(`El exchange respondió un error: ${readRetMsg(payload)}`, payload)
  }
  if (record.result === null || typeof record.result !== 'object') {
    throw new MarketDataError('La respuesta no trae "result"', payload)
  }
  return record.result as Record<string, unknown>
}

/**
 * Fila de klines V5 (`[start, open, high, low, close, volume, turnover]`) →
 * campos de vela; `null` si la forma no es la esperada.
 */
function toCandleFields(row: unknown): unknown {
  if (!Array.isArray(row) || row.length < 6) return null
  const [time, open, high, low, close, volume] = row
  return { time, open, high, low, close, volume }
}

/** `retMsg` del cuerpo de respuesta V5 (best effort); `''` si no lo trae. */
function readRetMsg(body: unknown): string {
  if (body !== null && typeof body === 'object' && 'retMsg' in body) {
    const message = (body as { retMsg: unknown }).retMsg
    if (typeof message === 'string') return message
  }
  return ''
}
