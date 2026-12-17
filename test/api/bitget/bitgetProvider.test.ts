import { describe, expect, it, vi } from 'vitest'
import { BitgetProvider } from '@/api/bitget/bitgetProvider'
import type { FetchLike } from '@/api/http'
import { MarketDataError } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { jsonResponse } from '../../support/api'
import { fakeWebSocketFactory } from '../../support/webSocket'

const BTC_USDT = Instrument.of('BTC', 'USDT')

function providerWith(fetchImpl: FetchLike): BitgetProvider {
  return new BitgetProvider({ fetch: fetchImpl, baseUrl: 'https://exchange.test' })
}

function urlOf(fetchImpl: FetchLike, call = 0): string {
  const calls = vi.mocked(fetchImpl).mock.calls
  expect(calls.length).toBeGreaterThan(call)
  return String(calls[call]?.[0])
}

/** Fila v2: `[ts, open, high, low, close, baseVol, quoteVol, …]`. */
function row(time: number, close = '105'): [string, string, string, string, string, string] {
  return [String(time), '100', '110', '90', close, '42']
}

function ok(data: unknown): Response {
  return jsonResponse({ code: '00000', msg: 'success', requestTime: 1, data })
}

describe('BitgetProvider', () => {
  it('declara el tope de su API como tamaño de página y su identidad', () => {
    const provider = new BitgetProvider()
    expect(provider.pageSize).toBe(1000)
    expect(provider.id).toBe('bitget')
  })

  describe('getCandles', () => {
    it('pide velas con la granularidad REST v2 del timeframe', async () => {
      const fetchImpl = vi.fn(async () => ok([]))
      const provider = providerWith(fetchImpl)

      await provider.getCandles(BTC_USDT, Timeframe.HOUR)

      const url = new URL(urlOf(fetchImpl))
      expect(url.origin).toBe('https://exchange.test')
      expect(url.pathname).toBe('/api/v2/spot/market/candles')
      expect(url.searchParams.get('symbol')).toBe('BTCUSDT')
      expect(url.searchParams.get('granularity')).toBe('1h')
      expect(url.searchParams.get('limit')).toBe(String(provider.pageSize))
      expect(url.searchParams.has('startTime')).toBe(false)
    })

    it('mapea los seis timeframes a granularidades v2', async () => {
      const expected: Record<string, string> = {
        '1m': '1min',
        '5m': '5min',
        '15m': '15min',
        '1h': '1h',
        '4h': '4h',
        '1d': '1day',
      }
      for (const timeframe of Timeframe.ALL) {
        const fetchImpl = vi.fn(async () => ok([]))
        await providerWith(fetchImpl).getCandles(BTC_USDT, timeframe)
        expect(new URL(urlOf(fetchImpl)).searchParams.get('granularity')).toBe(
          expected[timeframe.code],
        )
      }
    })

    it('con rango envía startTime, endTime y el límite calculado', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      // 00:00 → 04:00 en 1h = 5 velas
      await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR, {
        from: 0,
        to: 4 * Timeframe.HOUR.ms,
      })

      const url = new URL(urlOf(fetchImpl))
      expect(url.searchParams.get('startTime')).toBe('0')
      expect(url.searchParams.get('endTime')).toBe(String(4 * Timeframe.HOUR.ms))
      expect(url.searchParams.get('limit')).toBe('5')
    })

    it('convierte las filas string en velas validadas y ascendentes', async () => {
      const fetchImpl = vi.fn(async () => ok([row(3_000), row(1_000), row(2_000)]))

      const candles = await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)

      expect(candles.map((candle) => candle.time)).toEqual([1_000, 2_000, 3_000])
      expect(candles[2]?.close).toBe(105)
      expect(candles[0]?.volume).toBe(42)
    })

    it('un rango invertido lanza RangeError antes de salir a la red', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      await expect(
        providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR, { from: 5_000, to: 1_000 }),
      ).rejects.toThrow(RangeError)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('code ≠ 00000 lanza MarketDataError con el msg', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({ code: '400171', msg: 'Parameter verification failed', data: null }),
      )

      await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
        MarketDataError,
      )
      await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
        /Parameter verification failed/,
      )
    })

    it('un error HTTP lanza MarketDataError con el msg del cuerpo', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({ code: '400001', msg: 'Rate limit exceeded' }, 429),
      )

      await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
        /Rate limit exceeded/,
      )
    })

    it('data no array lanza MarketDataError', async () => {
      const fetchImpl = vi.fn(async () => ok('no-array'))

      await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
        MarketDataError,
      )
    })

    it('sin velas devuelve [] sin error', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      expect(await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).toEqual([])
    })

    it('una fila ninguna válida lanza MarketDataError', async () => {
      const fetchImpl = vi.fn(async () => ok([['nope'], ['nope']]))

      await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
        MarketDataError,
      )
    })
  })

  describe('listInstruments', () => {
    it('devuelve solo los pares online representables como Instrument', async () => {
      const fetchImpl = vi.fn(async () =>
        ok([
          { symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'online' },
          { symbol: 'ETHUSDT', baseCoin: 'ETH', quoteCoin: 'USDT', status: 'online' },
          { symbol: 'OLDCOIN', baseCoin: 'OLD', quoteCoin: 'USDT', status: 'offline' },
          { symbol: 'BADUSDT', baseCoin: 'FOO.BAR', quoteCoin: 'USDT', status: 'online' },
          'no-objeto',
        ]),
      )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['BTC/USDT', 'ETH/USDT'])
    })

    it('pide public/symbols en el host configurado', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      await providerWith(fetchImpl).listInstruments()

      expect(new URL(urlOf(fetchImpl)).pathname).toBe('/api/v2/spot/public/symbols')
    })

    it('code ≠ 00000 lanza MarketDataError', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({ code: '500001', msg: 'Internal error', data: null }),
      )

      await expect(providerWith(fetchImpl).listInstruments()).rejects.toThrow(MarketDataError)
    })
  })

  describe('streamCandles', () => {
    const PUSH_MESSAGE = {
      action: 'update',
      arg: { instType: 'SPOT', channel: 'candle1H', instId: 'BTCUSDT' },
      data: [['1700000000000', '100', '110', '90', '105', '42']],
      ts: 1_700_000_001_000,
    }

    function streamWith() {
      const { factory, sockets } = fakeWebSocketFactory()
      const provider = new BitgetProvider({ webSocket: factory })
      const onUpdate = vi.fn<(candle: Candle) => void>()
      const onError = vi.fn<(error: MarketDataError) => void>()
      const cancel = provider.streamCandles(BTC_USDT, Timeframe.HOUR, onUpdate, onError)
      return { sockets, onUpdate, onError, cancel }
    }

    it('abre el socket público v2 de Bitget', () => {
      const { sockets } = streamWith()

      expect(sockets).toHaveLength(1)
      expect(sockets[0]?.url).toBe('wss://ws.bitget.com/v2/ws/public')
    })

    it('al abrir envía el subscribe del canal candle del timeframe', () => {
      const { sockets } = streamWith()
      sockets[0]?.open()

      expect(sockets[0]?.sent).toEqual([
        JSON.stringify({
          op: 'subscribe',
          args: [{ instType: 'SPOT', channel: 'candle1H', instId: 'BTCUSDT' }],
        }),
      ])
    })

    it('mapea los seis timeframes a canales candle', () => {
      const expected: Record<string, string> = {
        '1m': 'candle1m',
        '5m': 'candle5m',
        '15m': 'candle15m',
        '1h': 'candle1H',
        '4h': 'candle4H',
        '1d': 'candle1D',
      }
      for (const timeframe of Timeframe.ALL) {
        const { factory, sockets } = fakeWebSocketFactory()
        const provider = new BitgetProvider({ webSocket: factory })
        provider.streamCandles(BTC_USDT, timeframe, () => undefined)
        sockets[0]?.open()

        expect(sockets[0]?.sent[0]).toContain(`"channel":"${expected[timeframe.code]}"`)
      }
    })

    it('convierte un push en la vela en curso', () => {
      const { sockets, onUpdate } = streamWith()
      sockets[0]?.open()
      sockets[0]?.message(PUSH_MESSAGE)

      expect(onUpdate).toHaveBeenCalledTimes(1)
      const [candle] = onUpdate.mock.calls[0] ?? []
      expect(candle?.time).toBe(1_700_000_000_000)
      expect(candle?.close).toBe(105)
    })

    it('acepta el mensaje real de Bitget (fila de 8 campos, capturado en vivo)', () => {
      const { sockets, onUpdate } = streamWith()
      sockets[0]?.open()
      // Captura real del canal candle1H (2026-12-17): los campos extra de la
      // fila (quoteVol, etc.) se ignoran; se leen los seis primeros.
      sockets[0]?.message({
        action: 'update',
        arg: { instType: 'SPOT', channel: 'candle1H', instId: 'BTCUSDT' },
        data: [
          [
            '1797519600000',
            '46004.18',
            '46307.62',
            '45070.5',
            '45634',
            '143.26',
            '6572126.43',
            '6572126.43',
          ],
        ],
        ts: 1_797_519_601_000,
      })

      expect(onUpdate).toHaveBeenCalledTimes(1)
      const [candle] = onUpdate.mock.calls[0] ?? []
      expect(candle?.time).toBe(1_797_519_600_000)
      expect(candle?.close).toBe(45634)
    })

    it('un event error corta la suscripción y lo notifica', () => {
      const { sockets, onError } = streamWith()
      sockets[0]?.open()
      sockets[0]?.message({ event: 'error', code: '30001', msg: 'channel does not exist' })

      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].name).toBe('MarketDataError')
      expect(sockets[0]?.closed).toBe(true)
    })

    it('un snapshot con varias velas toma la más reciente', () => {
      const { sockets, onUpdate } = streamWith()
      sockets[0]?.open()
      sockets[0]?.message({
        action: 'snapshot',
        arg: PUSH_MESSAGE.arg,
        data: [row(1_000), row(3_000, '111'), row(2_000)],
        ts: 1,
      })

      expect(onUpdate).toHaveBeenCalledTimes(1)
      expect(onUpdate.mock.calls[0]?.[0].time).toBe(3_000)
    })

    it('acks y mensajes ajenos se descartan sin cortar', () => {
      const { sockets, onUpdate, onError } = streamWith()
      sockets[0]?.open()

      sockets[0]?.message({ event: 'subscribe', arg: PUSH_MESSAGE.arg })
      sockets[0]?.message({ event: 'ping' })
      sockets[0]?.message('no es json')

      expect(onUpdate).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
      expect(sockets[0]?.closed).toBe(false)
    })

    it('un event error corta la suscripción y lo notifica', () => {
      const { sockets, onError } = streamWith()
      sockets[0]?.open()
      sockets[0]?.message({ event: 'error', code: '30001', msg: 'channel does not exist' })

      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].name).toBe('MarketDataError')
      expect(sockets[0]?.closed).toBe(true)
    })

    it('unsubscribe envía el mensaje y cierra', () => {
      const { sockets, cancel } = streamWith()
      sockets[0]?.open()
      cancel()

      expect(sockets[0]?.sent).toEqual([
        expect.stringContaining('"op":"subscribe"'),
        JSON.stringify({
          op: 'unsubscribe',
          args: [{ instType: 'SPOT', channel: 'candle1H', instId: 'BTCUSDT' }],
        }),
      ])
      expect(sockets[0]?.closed).toBe(true)
    })

    it('un corte de red reconecta con backoff y re-suscribe', () => {
      vi.useFakeTimers()
      try {
        const { sockets, onError } = streamWith()
        sockets[0]?.drop()

        expect(sockets).toHaveLength(1)
        vi.advanceTimersByTime(1000)
        expect(sockets).toHaveLength(2)
        sockets[1]?.open()
        expect(sockets[1]?.sent[0]).toContain('"op":"subscribe"')
        expect(onError).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
