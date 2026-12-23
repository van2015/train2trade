import { describe, expect, it, vi } from 'vitest'
import { SimpleFXProvider } from '@/api/simplefx/simplefxProvider'
import type { FetchLike } from '@/api/http'
import { MarketDataError } from '@/api/marketDataProvider'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { jsonResponse } from '../../support/api'

const BTC_USD = Instrument.of('BTC', 'USD')

function providerWith(fetchImpl: FetchLike): SimpleFXProvider {
  return new SimpleFXProvider({
    fetch: fetchImpl,
    baseUrl: 'https://candles.test',
    instrumentsUrl: 'https://catalog.test/utils/instruments.json',
  })
}

function urlOf(fetchImpl: FetchLike, call = 0): string {
  const calls = vi.mocked(fetchImpl).mock.calls
  expect(calls.length).toBeGreaterThan(call)
  return String(calls[call]?.[0])
}

/** Fila `CandleModel` de la spec (tiempo en segundos, volumen en `size`). */
function row(time: number, close = 105) {
  return { time, open: 100, high: 110, low: 90, close, size: 42 }
}

/** Envoltorio de la API: `{ data, code, message, webRequestId }`. */
function ok(data: unknown, code = 200, message = 'OK'): Response {
  return jsonResponse({ data, code, message, webRequestId: 'req-1' })
}

describe('SimpleFXProvider', () => {
  it('declara el tope de su API como tamaño de página y su identidad', () => {
    const provider = new SimpleFXProvider()

    expect(provider.id).toBe('simplefx')
    expect(provider.pageSize).toBe(10000) // `GET /candles/countLimit` (verificado en vivo)
  })

  it('acepta una API key sin usarla (los endpoints de datos son públicos)', () => {
    expect(() => new SimpleFXProvider({ apiKey: 'secreta' })).not.toThrow()
  })

  describe('getCandles', () => {
    it('pide velas con symbol y cPeriod en segundos, sin rango', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      await providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)

      const url = new URL(urlOf(fetchImpl))
      expect(url.origin).toBe('https://candles.test')
      expect(url.pathname).toBe('/api/v3/candles')
      expect(url.searchParams.get('symbol')).toBe('BTCUSD')
      expect(url.searchParams.get('cPeriod')).toBe('3600')
      // Sin rango la API devuelve las recientes: no se mandan extremos.
      expect(url.searchParams.has('timeFrom')).toBe(false)
      expect(url.searchParams.has('timeTo')).toBe(false)
    })

    it('mapea los seis timeframes a cPeriod en segundos', async () => {
      const expected: Record<string, number> = {
        '1m': 60,
        '5m': 300,
        '15m': 900,
        '1h': 3600,
        '4h': 14400,
        '1d': 86400,
      }

      for (const timeframe of Timeframe.ALL) {
        const fetchImpl = vi.fn(async () => ok([]))
        await providerWith(fetchImpl).getCandles(BTC_USD, timeframe)

        expect(new URL(urlOf(fetchImpl)).searchParams.get('cPeriod')).toBe(
          String(expected[timeframe.code]),
        )
      }
    })

    it('pasa el rango en epoch seconds (la API no trabaja en ms)', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      await providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR, {
        from: 1_700_000_000_000,
        to: 1_700_003_600_000,
      })

      const url = new URL(urlOf(fetchImpl))
      expect(url.searchParams.get('timeFrom')).toBe('1700000000')
      expect(url.searchParams.get('timeTo')).toBe('1700003600')
    })

    it('con un solo extremo del rango manda solo ese parámetro', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      await providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR, {
        from: 1_700_000_000_000,
      })

      const url = new URL(urlOf(fetchImpl))
      expect(url.searchParams.get('timeFrom')).toBe('1700000000')
      expect(url.searchParams.has('timeTo')).toBe(false)
    })

    it('mapea time (segundos → ms) y size → volume', async () => {
      const fetchImpl = vi.fn(async () => ok([row(1_700_000_000, 105)]))

      const candles = await providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)

      expect(candles).toHaveLength(1)
      expect(candles[0]).toMatchObject({
        time: 1_700_000_000_000,
        open: 100,
        high: 110,
        low: 90,
        close: 105,
        volume: 42,
      })
    })

    it('un símbolo sin velas responde 200 con data vacío: no es error', async () => {
      const fetchImpl = vi.fn(async () => ok([]))

      await expect(providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)).resolves.toEqual([])
    })

    it('data que no es array → MarketDataError', async () => {
      const fetchImpl = vi.fn(async () => ok({ candles: [] }))

      await expect(
        providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR),
      ).rejects.toThrowError(MarketDataError)
    })

    it('un code distinto de 200 → error con el message del cuerpo', async () => {
      const fetchImpl = vi.fn(async () => ok(null, 500, 'boom'))

      await expect(providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)).rejects.toThrow(
        'El exchange respondió un error: boom',
      )
    })

    it('con filas y ninguna válida → error (las válidas se descartan en silencio)', async () => {
      const fetchImpl = vi.fn(async () => ok([{ foo: 'bar' }]))

      await expect(providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)).rejects.toThrow(
        'La respuesta no contiene velas válidas',
      )
    })

    it('un HTTP de error → MarketDataError con el message del cuerpo', async () => {
      const fetchImpl = vi.fn(async () => jsonResponse({ code: 409, message: 'nope' }, 409))

      await expect(providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)).rejects.toThrow(
        'El exchange respondió 409: nope',
      )
    })

    it('la red caída → MarketDataError citando el host de velas', async () => {
      const fetchImpl = vi.fn(async () => {
        throw new Error('ECONNREFUSED')
      })

      await expect(providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)).rejects.toThrow(
        'No se pudo contactar con el exchange (https://candles.test)',
      )
    })
  })

  describe('listInstruments', () => {
    it('deriva base/quote de symbol + priceCurrency (sin envoltorio)', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({
          '166': { symbol: 'BTCUSD', priceCurrency: 'USD' },
          '167': { symbol: 'ETHBTC', priceCurrency: 'BTC' },
        }),
      )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['BTC/USD', 'ETH/BTC'])
      expect(new URL(urlOf(fetchImpl)).origin).toBe('https://catalog.test')
    })

    it('descarta los símbolos que no terminan en su monizada (stocks con punto)', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({
          '1': { symbol: 'BAC.US', priceCurrency: 'USD' },
          '2': { symbol: 'BTCUSD', priceCurrency: 'USD' },
          '3': { symbol: 'BTCUSD' }, // sin priceCurrency: no se puede derivar
        }),
      )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['BTC/USD'])
    })

    it('una respuesta que no es un objeto → MarketDataError', async () => {
      const fetchImpl = vi.fn(async () => jsonResponse(['nope']))

      await expect(providerWith(fetchImpl).listInstruments()).rejects.toThrowError(MarketDataError)
    })

    it('el JSON ilegible → MarketDataError (vía getJson)', async () => {
      const fetchImpl = vi.fn(
        async () =>
          new Response('<html>502</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
      )

      await expect(providerWith(fetchImpl).listInstruments()).rejects.toThrow(
        'La respuesta del exchange no es JSON válido',
      )
    })
  })
})
