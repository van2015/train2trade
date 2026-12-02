import { describe, expect, it, vi } from 'vitest'
import { BybitProvider } from '@/api/bybit/bybitProvider'
import type { FetchLike } from '@/api/http'
import { MarketDataError } from '@/api/marketDataProvider'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { jsonResponse } from '../../support/api'

const BTC_USDT = Instrument.of('BTC', 'USDT')

function providerWith(fetchImpl: FetchLike): BybitProvider {
  return new BybitProvider({ fetch: fetchImpl, baseUrl: 'https://exchange.test' })
}

function urlOf(fetchImpl: FetchLike, call = 0): string {
  const calls = vi.mocked(fetchImpl).mock.calls
  expect(calls.length).toBeGreaterThan(call)
  return String(calls[call]?.[0])
}

/** Fila V5: `[start, open, high, low, close, volume, turnover]`. */
function klineRow(
  start: number,
  close = '105',
): [string, string, string, string, string, string, string] {
  return [String(start), '100', '110', '90', close, '42', '4200']
}

function ok(list: unknown, extra: Record<string, unknown> = {}) {
  return jsonResponse({ retCode: 0, retMsg: 'OK', result: { list, ...extra } })
}

describe('BybitProvider', () => {
  it('declara el tope de kline de V5 como tamaño de página y su identidad', () => {
    const provider = new BybitProvider()
    expect(provider.pageSize).toBe(1000)
    expect(provider.id).toBe('bybit')
  })

  it('pide kline de spot con symbol, intervalo V5 y límite', async () => {
    const fetchImpl = vi.fn(async () => ok([]))
    const provider = providerWith(fetchImpl)

    await provider.getCandles(BTC_USDT, Timeframe.HOUR)

    const url = new URL(urlOf(fetchImpl))
    expect(url.pathname).toBe('/v5/market/kline')
    expect(url.searchParams.get('category')).toBe('spot')
    expect(url.searchParams.get('symbol')).toBe('BTCUSDT')
    expect(url.searchParams.get('interval')).toBe('60')
    expect(url.searchParams.get('limit')).toBe(String(provider.pageSize))
    expect(url.searchParams.has('start')).toBe(false)
    expect(url.searchParams.has('end')).toBe(false)
  })

  it('mapea los seis timeframes al intervalo V5', async () => {
    const expected: Record<string, string> = {
      '1m': '1',
      '5m': '5',
      '15m': '15',
      '1h': '60',
      '4h': '240',
      '1d': 'D',
    }
    const provider = providerWith(vi.fn(async () => ok([])))

    for (const timeframe of Timeframe.ALL) {
      const fetchImpl = vi.fn(async () => ok([]))
      await new BybitProvider({ fetch: fetchImpl, baseUrl: 'https://exchange.test' }).getCandles(
        BTC_USDT,
        timeframe,
      )
      expect(new URL(urlOf(fetchImpl)).searchParams.get('interval')).toBe(expected[timeframe.code])
    }
    expect(provider.pageSize).toBe(1000)
  })

  it('invierte el orden descendente de Bybit y devuelve velas ascendentes', async () => {
    const fetchImpl = vi.fn(async () => ok([klineRow(3_000), klineRow(1_000), klineRow(2_000)]))

    const candles = await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)

    expect(candles.map((candle) => candle.time)).toEqual([1_000, 2_000, 3_000])
    expect(candles[2]?.close).toBe(105)
  })

  it('con rango envía start, end y el límite calculado', async () => {
    const fetchImpl = vi.fn(async () => ok([]))

    // 00:00 → 04:00 en 1h = 5 velas
    await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR, {
      from: 0,
      to: 4 * Timeframe.HOUR.ms,
    })

    const url = new URL(urlOf(fetchImpl))
    expect(url.searchParams.get('start')).toBe('0')
    expect(url.searchParams.get('end')).toBe(String(4 * Timeframe.HOUR.ms))
    expect(url.searchParams.get('limit')).toBe('5')
  })

  it('rechaza un rango invertido antes de salir a la red', async () => {
    const fetchImpl = vi.fn(async () => ok([]))

    await expect(
      providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR, { from: 5_000, to: 1_000 }),
    ).rejects.toThrow(RangeError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('retCode ≠ 0 lanza MarketDataError con el retMsg', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ retCode: 10001, retMsg: 'Invalid symbol', result: {} }),
    )

    await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
      MarketDataError,
    )
    await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
      /Invalid symbol/,
    )
  })

  it('un error HTTP lanza MarketDataError con el retMsg del cuerpo', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ retCode: 10006, retMsg: 'Rate limit exceeded' }, 429),
    )

    await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
      /Rate limit exceeded/,
    )
  })

  it('si la red falla lanza MarketDataError', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })

    await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
      MarketDataError,
    )
  })

  it('un result sin list lanza MarketDataError', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ retCode: 0, retMsg: 'OK', result: {} }))

    await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
      MarketDataError,
    )
  })

  it('una lista con filas ninguna válida lanza MarketDataError', async () => {
    const fetchImpl = vi.fn(async () => ok([['nope'], ['nope']]))

    await expect(providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).rejects.toThrow(
      MarketDataError,
    )
  })

  it('una lista vacía devuelve [] sin error (sin velas aún para el par)', async () => {
    const fetchImpl = vi.fn(async () => ok([]))

    expect(await providerWith(fetchImpl).getCandles(BTC_USDT, Timeframe.HOUR)).toEqual([])
  })

  describe('listInstruments', () => {
    it('devuelve los pares spot en Trading representables como Instrument', async () => {
      const fetchImpl = vi.fn(async () =>
        ok([
          { baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading' },
          { baseCoin: 'ETH', quoteCoin: 'USDT', status: 'Trading' },
          { baseCoin: 'OLD', quoteCoin: 'USDT', status: 'Closed' },
          { baseCoin: 'FOO-BAR', quoteCoin: 'USDT', status: 'Trading' },
          'no-objeto',
        ]),
      )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['BTC/USDT', 'ETH/USDT'])
    })

    it('pagina con cursor hasta agotar el listado', async () => {
      const fetchImpl = vi
        .fn<FetchLike>()
        .mockResolvedValueOnce(
          ok([{ baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading' }], {
            nextPageCursor: 'página-2',
          }),
        )
        .mockResolvedValueOnce(
          ok([{ baseCoin: 'ETH', quoteCoin: 'USDT', status: 'Trading' }], { nextPageCursor: '' }),
        )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['BTC/USDT', 'ETH/USDT'])
      expect(fetchImpl).toHaveBeenCalledTimes(2)
      expect(new URL(urlOf(fetchImpl, 0)).searchParams.has('cursor')).toBe(false)
      expect(new URL(urlOf(fetchImpl, 1)).searchParams.get('cursor')).toBe('página-2')
    })

    it('retCode ≠ 0 lanza MarketDataError', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({ retCode: 10001, retMsg: 'Bad request', result: {} }),
      )

      await expect(providerWith(fetchImpl).listInstruments()).rejects.toThrow(MarketDataError)
    })
  })
})
