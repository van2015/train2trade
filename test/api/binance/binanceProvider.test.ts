import { describe, expect, it, vi } from 'vitest'
import { BinanceProvider } from '@/api/binance/binanceProvider'
import type { FetchLike } from '@/api/http'
import { MarketDataError } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { jsonResponse, kline } from '../../support/api'
import { fakeWebSocketFactory } from '../../support/webSocket'

const BTC_USDT = Instrument.of('BTC', 'USDT')

function providerWith(fetchImpl: FetchLike): BinanceProvider {
  return new BinanceProvider({ fetch: fetchImpl, baseUrl: 'https://exchange.test' })
}

function urlOf(fetchImpl: FetchLike): string {
  const calls = vi.mocked(fetchImpl).mock.calls
  expect(calls).toHaveLength(1)
  return String(calls[0]?.[0])
}

describe('BinanceProvider', () => {
  it('declara el tope de `/api/v3/klines` como tamaño de página', () => {
    expect(new BinanceProvider().pageSize).toBe(1000)
  })

  it('sin rango pide las velas más recientes con el límite máximo', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([kline(1_000_000)]))
    const provider = providerWith(fetchImpl)

    const candles = await provider.getCandles(BTC_USDT, Timeframe.HOUR)

    const url = new URL(urlOf(fetchImpl))
    expect(url.origin).toBe('https://exchange.test')
    expect(url.pathname).toBe('/api/v3/klines')
    expect(url.searchParams.get('symbol')).toBe('BTCUSDT')
    expect(url.searchParams.get('interval')).toBe('1h')
    expect(url.searchParams.get('limit')).toBe(String(provider.pageSize))
    expect(url.searchParams.has('startTime')).toBe(false)
    expect(url.searchParams.has('endTime')).toBe(false)
    expect(candles).toHaveLength(1)
  })

  it('convierte las filas de klines en velas validadas y ascendentes', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse([
        kline(3_000, '300', '310', '290', '305'),
        kline(1_000, '100'),
        kline(2_000, '200'),
      ]),
    )
    const provider = providerWith(fetchImpl)

    const candles = await provider.getCandles(BTC_USDT, Timeframe.HOUR)

    expect(candles.map((candle) => candle.time)).toEqual([1_000, 2_000, 3_000])
    expect(candles[1]?.open).toBe(200)
    expect(candles[2]?.close).toBe(305)
    expect(candles[2]?.volume).toBe(42)
  })

  it('con un rango envía startTime, endTime y el límite calculado', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([]))
    const provider = providerWith(fetchImpl)

    // 00:00 → 04:00 en 1h = 5 velas
    await provider.getCandles(BTC_USDT, Timeframe.HOUR, { from: 0, to: 4 * Timeframe.HOUR.ms })

    const url = new URL(urlOf(fetchImpl))
    expect(url.searchParams.get('startTime')).toBe('0')
    expect(url.searchParams.get('endTime')).toBe(String(4 * Timeframe.HOUR.ms))
    expect(url.searchParams.get('limit')).toBe('5')
  })

  it('admite un rango abierto por la izquierda o por la derecha', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([]))
    const provider = providerWith(fetchImpl)

    await provider.getCandles(BTC_USDT, Timeframe.DAY, { to: 5_000 })
    expect(new URL(urlOf(fetchImpl)).searchParams.get('endTime')).toBe('5000')
    expect(new URL(urlOf(fetchImpl)).searchParams.get('limit')).toBe(String(provider.pageSize))

    fetchImpl.mockClear()
    await provider.getCandles(BTC_USDT, Timeframe.DAY, { from: 1_000 })
    expect(new URL(urlOf(fetchImpl)).searchParams.get('startTime')).toBe('1000')
    expect(new URL(urlOf(fetchImpl)).searchParams.get('endTime')).toBeNull()
    expect(new URL(urlOf(fetchImpl)).searchParams.get('limit')).toBe(String(provider.pageSize))
  })

  it('rechaza un rango invertido antes de salir a la red', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([]))
    const provider = providerWith(fetchImpl)

    await expect(
      provider.getCandles(BTC_USDT, Timeframe.HOUR, { from: 5_000, to: 1_000 }),
    ).rejects.toThrow(RangeError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('lanza MarketDataError ante un error HTTP con el mensaje del exchange', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ code: -1121, msg: 'Invalid symbol.' }, 400))
    const provider = providerWith(fetchImpl)

    await expect(provider.getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(MarketDataError)
    await expect(provider.getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(/Invalid symbol/)
    await expect(provider.getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(/400/)
  })

  it('lanza MarketDataError si la red falla', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const provider = providerWith(fetchImpl)

    await expect(provider.getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(MarketDataError)
  })

  it('lanza MarketDataError si la respuesta no es un array', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'unexpected' }))
    const provider = providerWith(fetchImpl)

    await expect(provider.getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(MarketDataError)
  })

  it('lanza MarketDataError si ninguna fila del array es una vela válida', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([['nope'], ['nope']]))
    const provider = providerWith(fetchImpl)

    await expect(provider.getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(MarketDataError)
  })

  it('descarta filas inválidas puntuales sin abortar la consulta', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([['bad'], kline(1_000)]))
    const provider = providerWith(fetchImpl)

    const candles = await provider.getCandles(BTC_USDT, Timeframe.HOUR)

    expect(candles).toHaveLength(1)
    expect(candles[0]?.time).toBe(1_000)
  })

  it('el nombre del error permite identificarlo en la UI', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('boom')
    })

    try {
      await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)
      expect.unreachable('debió lanzar')
    } catch (error) {
      expect((error as MarketDataError).name).toBe('MarketDataError')
    }
  })

  describe('listInstruments (T4)', () => {
    const EXCHANGE_INFO = {
      symbols: [
        { symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT' },
        { symbol: 'ETHUSDT', status: 'TRADING', baseAsset: 'ETH', quoteAsset: 'USDT' },
        { symbol: 'BNBUSDT', status: 'BREAK', baseAsset: 'BNB', quoteAsset: 'USDT' },
        { symbol: 'FOOUSDT', status: 'TRADING', baseAsset: 'FOO-BAR', quoteAsset: 'USDT' },
        { symbol: 'BADUSDT', status: 'TRADING', baseAsset: 'FOO.BAR', quoteAsset: 'USDT' },
        'no-objeto',
      ],
    }

    it('declara su identidad de proveedor', () => {
      expect(new BinanceProvider().id).toBe('binance')
    })

    it('devuelve solo los pares TRADING representables como Instrument', async () => {
      const fetchImpl = vi.fn(async () => jsonResponse(EXCHANGE_INFO))

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['BTC/USDT', 'ETH/USDT'])
    })

    it('pide exchangeInfo en el host configurado', async () => {
      const fetchImpl = vi.fn(async () => jsonResponse(EXCHANGE_INFO))

      await providerWith(fetchImpl).listInstruments()

      const url = new URL(urlOf(fetchImpl))
      expect(url.pathname).toBe('/api/v3/exchangeInfo')
    })

    it('un cuerpo sin symbols lanza MarketDataError', async () => {
      const fetchImpl = vi.fn(async () => jsonResponse({ unexpected: true }))

      await expect(providerWith(fetchImpl).listInstruments()).rejects.toThrow(MarketDataError)
    })

    it('un error HTTP lanza MarketDataError con el mensaje del exchange', async () => {
      const fetchImpl = vi.fn(async () => jsonResponse({ code: -1000, msg: 'Unknown error' }, 500))

      await expect(providerWith(fetchImpl).listInstruments()).rejects.toThrow(/Unknown error/)
    })
  })

  describe('streamCandles (T1)', () => {
    const KLINE_MESSAGE = {
      e: 'kline',
      E: 1_700_000_000_000,
      s: 'BTCUSDT',
      k: {
        t: 1_700_000_000_000,
        o: '100',
        h: '110',
        l: '90',
        c: '105',
        v: '42',
        x: false,
      },
    }

    function streamWith() {
      const { factory, sockets } = fakeWebSocketFactory()
      const provider = new BinanceProvider({ webSocket: factory })
      const onUpdate = vi.fn<(candle: Candle) => void>()
      const onError = vi.fn<(error: MarketDataError) => void>()
      const cancel = provider.streamCandles(BTC_USDT, Timeframe.HOUR, onUpdate, onError)
      return { sockets, onUpdate, onError, cancel }
    }

    it('abre el socket del canal @kline del par y timeframe', () => {
      const { sockets } = streamWith()

      expect(sockets).toHaveLength(1)
      expect(sockets[0]?.url).toBe('wss://stream.binance.com:9443/ws/btcusdt@kline_1h')
    })

    it('convierte un mensaje kline en la vela en curso', () => {
      const { sockets, onUpdate } = streamWith()
      sockets[0]?.open()
      sockets[0]?.message(KLINE_MESSAGE)

      expect(onUpdate).toHaveBeenCalledTimes(1)
      const [candle] = onUpdate.mock.calls[0] ?? []
      expect(candle?.time).toBe(1_700_000_000_000)
      expect(candle?.open).toBe(100)
      expect(candle?.close).toBe(105)
      expect(candle?.volume).toBe(42)
    })

    it('mensajes ajenos, no JSON o velas malformadas se descartan sin cortar', () => {
      const { sockets, onUpdate, onError } = streamWith()
      sockets[0]?.open()

      sockets[0]?.message({ e: 'somethingElse' })
      sockets[0]?.message('esto no es json')
      sockets[0]?.message({ e: 'kline', k: { t: 'bad', o: 'x' } })

      expect(onUpdate).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
      expect(sockets[0]?.closed).toBe(false)
    })

    it('un error del exchange corta la suscripción y lo notifica', () => {
      const { sockets, onError } = streamWith()
      sockets[0]?.open()
      sockets[0]?.message({ error: { code: -1121, msg: 'Invalid symbol.' } })

      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]?.[0].name).toBe('MarketDataError')
      expect(sockets[0]?.closed).toBe(true)
    })

    it('un corte de red reconecta con backoff sin avisar (D11)', () => {
      vi.useFakeTimers()
      try {
        const { sockets, onError } = streamWith()
        sockets[0]?.drop()

        expect(sockets).toHaveLength(1) // aún no: espera el backoff (1 s)
        vi.advanceTimersByTime(1000)
        expect(sockets).toHaveLength(2)
        expect(onError).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it('unsubscribe cierra el socket y detiene la reconexión', () => {
      vi.useFakeTimers()
      try {
        const { sockets, cancel } = streamWith()
        sockets[0]?.open()
        cancel()

        expect(sockets[0]?.closed).toBe(true)
        vi.advanceTimersByTime(60_000)
        expect(sockets).toHaveLength(1) // ninguna reconexión tras cancelar
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
