import { Candle } from '@/domain/candles/candle'
import { normalizeCandles } from '@/domain/candles/normalize'
import { Timeframe, type TimeframeCode } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { candleLimitForRange } from '@/api/candleRequest'
import { getJson, type FetchLike } from '@/api/http'
import { openKlineStream } from '@/api/klineStream'
import { MarketDataError, type MarketDataProvider, type TimeRange } from '@/api/marketDataProvider'
import { openWebSocket, type WebSocketFactory } from '@/api/webSocket'

const DEFAULT_BASE_URL = 'https://api.bitget.com'
const DEFAULT_WS_URL = 'wss://ws.bitget.com/v2/ws/public'

/** Tope de `/api/v2/spot/market/candles`: Bitget sirve como máximo 1000 velas por petición. */
const PAGE_SIZE = 1000

/** `code` de éxito de la API v2 de Bitget. */
const OK_CODE = '00000'

/**
 * Códigos `Timeframe` → granularidad REST v2 (verificada en vivo 2026-12-17:
 * la lista oficial admite `1min,3min,5min,15min,30min,1h,4h,6h,12h,1day,…`).
 */
const REST_GRANULARITIES: Record<TimeframeCode, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '1h': '1h',
  '4h': '4h',
  '1d': '1day',
}

/**
 * Códigos `Timeframe` → canal WS `candle{…}` (los canales WS difieren de los
 * REST según ccxt: `1h → candle1H`…). La doc oficial lista `candle15`, pero
 * el mapeo real de ccxt es `15m → candle15m`.
 */
const WS_CHANNELS: Record<TimeframeCode, string> = {
  '1m': 'candle1m',
  '5m': 'candle5m',
  '15m': 'candle15m',
  '1h': 'candle1H',
  '4h': 'candle4H',
  '1d': 'candle1D',
}

export interface BitgetProviderOptions {
  baseUrl?: string
  fetch?: FetchLike
  /**
   * Aceptada y **no usada**: los datos públicos de Bitget (REST y WebSocket)
   * no requieren key (plan `live-feed-plan.md`, D2). El campo existe para el
   * inyectado genérico del registro de proveedores.
   */
  apiKey?: string
  /** Fábrica de WS inyectable (tests). */
  webSocket?: WebSocketFactory
}

/**
 * Velas contra la API pública v2 de Bitget (`/api/v2/spot/market/candles`) y
 * catálogo desde `/api/v2/spot/public/symbols`. Las respuestas envuelven el
 * resultado en `code`/`msg` (`"00000"` = éxito) y traen las velas como
 * arrays `[ts, o, h, l, c, vol, …]` **ascendentes**. El stream en vivo usa el
 * canal `candle{granularity}` — verificado en vivo (2026-12-17): este
 * endpoint público **no admite ping** (`{"op":"ping"}` responde
 * `event:error 30002` y no hace falta keep-alive). Fallos → `MarketDataError`.
 */
export class BitgetProvider implements MarketDataProvider {
  readonly id = 'bitget' as const
  readonly pageSize = PAGE_SIZE
  private readonly baseUrl: string
  private readonly fetchImpl: FetchLike
  private readonly wsFactory: WebSocketFactory

  constructor(options: BitgetProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
    this.fetchImpl = options.fetch ?? ((url) => fetch(url))
    this.wsFactory = options.webSocket ?? openWebSocket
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
      symbol: instrument.exchangeSymbol,
      granularity: REST_GRANULARITIES[timeframe.code],
      limit: String(limit),
    })
    if (from !== undefined) params.set('startTime', String(from))
    if (to !== undefined) params.set('endTime', String(to))

    const payload = await getJson(
      `${this.baseUrl}/api/v2/spot/market/candles?${params.toString()}`,
      {
        baseUrl: this.baseUrl,
        fetch: this.fetchImpl,
        describeErrorBody: readMessage,
      },
    )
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

  /** Pares spot `online` de `public/symbols`; los no representables se descartan. */
  async listInstruments(): Promise<readonly Instrument[]> {
    const payload = await getJson(`${this.baseUrl}/api/v2/spot/public/symbols`, {
      baseUrl: this.baseUrl,
      fetch: this.fetchImpl,
      describeErrorBody: readMessage,
    })
    const list = readData(payload)

    if (!Array.isArray(list)) {
      throw new MarketDataError('Se esperaba un array de instrumentos', list)
    }
    const instruments: Instrument[] = []
    for (const entry of list) {
      if (entry === null || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      if (record.status !== 'online') continue
      try {
        instruments.push(Instrument.of(record.baseCoin, record.quoteCoin))
      } catch {
        // Símbolo no representable como Instrument: se descarta del catálogo.
      }
    }
    return instruments
  }

  /**
   * Vela en curso por el canal `candle{granularity}` (plan `live-feed-plan.md`,
   * D1): ~1 Hz, sin cuota REST, reconexión silenciosa (`openKlineStream`).
   */
  streamCandles(
    instrument: Instrument,
    timeframe: Timeframe,
    onUpdate: (candle: Candle) => void,
    onError?: (error: MarketDataError) => void,
  ): () => void {
    const arg = {
      instType: 'SPOT',
      channel: WS_CHANNELS[timeframe.code],
      instId: instrument.exchangeSymbol,
    }
    return openKlineStream({
      connect: () => this.wsFactory(DEFAULT_WS_URL),
      onOpen: (socket) => socket.send(JSON.stringify({ op: 'subscribe', args: [arg] })),
      onCancel: (socket) => socket.send(JSON.stringify({ op: 'unsubscribe', args: [arg] })),
      parse: parsePushMessage,
      onUpdate,
      onError: onError ?? (() => undefined),
    })
  }
}

/**
 * Mensaje del canal `candle*` → vela en curso; `null` para acks, heartbeats,
 * otros canales o velas malformadas (se descartan, no cortan el stream). Un
 * `event: error` del exchange es fatal.
 */
function parsePushMessage(data: string): Candle | null {
  const payload = safeJsonParse(data)
  if (payload === null || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>

  if (record.event === 'error') {
    throw new MarketDataError('El stream rechazó la suscripción', record)
  }
  if (typeof record.action !== 'string' || !Array.isArray(record.data)) return null

  // `data` trae velas (snapshot) o la vela actualizada (update): se toma la
  // de mayor timestamp, válida en ambos órdenes.
  let latest: unknown = null
  let latestTime = -Infinity
  for (const row of record.data) {
    const time = rowTime(row)
    if (time !== null && time > latestTime) {
      latestTime = time
      latest = row
    }
  }
  const fields = toCandleFields(latest)
  if (fields === null) return null
  try {
    return Candle.from(fields)
  } catch {
    return null
  }
}

/** Timestamp de una fila `[ts, …]`; `null` si la forma no es la esperada. */
function rowTime(row: unknown): number | null {
  if (!Array.isArray(row) || row.length < 6) return null
  const time = Number(row[0])
  return Number.isFinite(time) ? time : null
}

/**
 * Fila `[ts, open, high, low, close, volume, …]` → campos de vela; `null` si
 * la forma no es la esperada (la descartará `normalizeCandles`).
 */
function toCandleFields(row: unknown): unknown {
  if (!Array.isArray(row) || row.length < 6) return null
  const [time, open, high, low, close, volume] = row
  return { time, open, high, low, close, volume }
}

/**
 * `data` de una respuesta v2 con `code` comprobado; lanza `MarketDataError`
 * si el código no es el de éxito (los HTTP de error ya traduce `getJson`).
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

/** `msg` del cuerpo de respuesta v2 (best effort); `''` si no lo trae. */
function readMessage(body: unknown): string {
  if (body !== null && typeof body === 'object' && 'msg' in body) {
    const message = (body as { msg: unknown }).msg
    if (typeof message === 'string') return message
  }
  return ''
}

/** `JSON.parse` tolerante: un cuerpo no JSON es un mensaje descartable, no un error. */
function safeJsonParse(data: string): unknown {
  try {
    return JSON.parse(data)
  } catch {
    return null
  }
}
