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
      const fetchImpl = vi.fn(async () => ok([row(1_700_000_000)]))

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
        const fetchImpl = vi.fn(async () => ok([row(1_700_000_000)]))
        await providerWith(fetchImpl).getCandles(BTC_USD, timeframe)

        expect(new URL(urlOf(fetchImpl)).searchParams.get('cPeriod')).toBe(
          String(expected[timeframe.code]),
        )
      }
    })

    it('pasa el rango en epoch seconds (la API no trabaja en ms)', async () => {
      const fetchImpl = vi.fn(async () => ok([row(1_700_000_000)]))

      await providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR, {
        from: 1_700_000_000_000,
        to: 1_700_003_600_000,
      })

      const url = new URL(urlOf(fetchImpl))
      expect(url.searchParams.get('timeFrom')).toBe('1700000000')
      expect(url.searchParams.get('timeTo')).toBe('1700003600')
    })

    it('con un solo extremo del rango manda solo ese parámetro', async () => {
      const fetchImpl = vi.fn(async () => ok([row(1_700_000_000)]))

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

    it('descarta los symbols sin priceCurrency o con la quote vacía (no derivables)', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({
          '1': { symbol: 'BTCUSD' }, // sin priceCurrency
          '2': { symbol: 'XAUUSD', priceCurrency: '' }, // quote vacía
          '3': { symbol: 'EURUSD', priceCurrency: 'USD' },
        }),
      )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual(['EUR/USD'])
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

  describe('catálogo completo (acciones, índices y el resto)', () => {
    it('codifica quitando el sufijo de mercado cuando el symbol no termina en la quote', async () => {
      const fetchImpl = vi.fn(async () =>
        jsonResponse({
          '1': { symbol: 'BAC.US', priceCurrency: 'USD' },
          '2': { symbol: 'US30', priceCurrency: 'USD' },
          '3': { symbol: 'UK100', priceCurrency: 'GBP' },
          '4': { symbol: 'AAPL.US', priceCurrency: 'USD' },
          '5': { symbol: 'OIL', priceCurrency: 'USD' },
        }),
      )

      const instruments = await providerWith(fetchImpl).listInstruments()

      expect(instruments.map(String)).toEqual([
        'BAC/USD',
        'US30/USD',
        'UK100/GBP',
        'AAPL/USD',
        'OIL/USD',
      ])
    })

    it('una colisión de codificación la gana la forma canónica (regla A)', async () => {
      // `A.US` (acción) y `AUSD` (par) codifican ambos a `A/USD`.
      const fetchImpl = vi.fn(async (url: string) => {
        const target = String(url)
        if (target.includes('instruments.json')) {
          return jsonResponse({
            '1': { symbol: 'A.US', priceCurrency: 'USD' },
            '2': { symbol: 'AUSD', priceCurrency: 'USD' },
          })
        }
        return target.includes('symbol=A.US') ? ok([row(1_700_000_000)]) : ok([])
      })
      const provider = providerWith(fetchImpl)

      expect((await provider.listInstruments()).map(String)).toEqual(['A/USD'])
      // Gana `AUSD` (que es además el form directo): no se reintenta con la acción.
      await expect(provider.getCandles(Instrument.of('A', 'USD'), Timeframe.HOUR)).resolves.toEqual(
        [],
      )
    })
  })

  describe('resolución del symbol (mapa del catálogo)', () => {
    const CATALOG = { '1': { symbol: 'BAC.US', priceCurrency: 'USD' } }

    it('los pares se resuelven con base + quote sin tocar el catálogo', async () => {
      const fetchImpl = vi.fn(async () => ok([row(1_700_000_000)]))

      const candles = await providerWith(fetchImpl).getCandles(BTC_USD, Timeframe.HOUR)

      expect(candles).toHaveLength(1)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(new URL(urlOf(fetchImpl)).searchParams.get('symbol')).toBe('BTCUSD')
    })

    it('con la respuesta vacía carga el catálogo y reintenta con el symbol del mapa', async () => {
      const fetchImpl = vi.fn(async (url: string) => {
        const target = String(url)
        if (target.includes('instruments.json')) return jsonResponse(CATALOG)
        if (target.includes('symbol=BACUSD')) return ok([]) // ese par no existe
        return ok([row(1_700_000_000)]) // `BAC.US` sí
      })

      const candles = await providerWith(fetchImpl).getCandles(
        Instrument.of('BAC', 'USD'),
        Timeframe.HOUR,
      )

      expect(candles).toHaveLength(1)
      const symbols = vi
        .mocked(fetchImpl)
        .mock.calls.map(([url]) => new URL(String(url)).searchParams.get('symbol'))
        .filter((symbol) => symbol !== null)
      expect(symbols).toEqual(['BACUSD', 'BAC.US'])
    })

    it('el catálogo se pide una sola vez por instancia', async () => {
      const fetchImpl = vi.fn(async (url: string) =>
        String(url).includes('instruments.json') ? jsonResponse(CATALOG) : ok([]),
      )
      const provider = providerWith(fetchImpl)

      await provider.listInstruments()
      await provider.getCandles(Instrument.of('BAC', 'USD'), Timeframe.HOUR)
      await provider.getCandles(Instrument.of('NOSY', 'USD'), Timeframe.HOUR) // sin clave

      const catalogCalls = vi
        .mocked(fetchImpl)
        .mock.calls.filter(([url]) => String(url).includes('instruments.json'))
      expect(catalogCalls).toHaveLength(1)
    })

    it('si el catálogo falla, la descarga sigue con el fallback (sin lanzar)', async () => {
      const fetchImpl = vi.fn(async (url: string) =>
        String(url).includes('instruments.json')
          ? jsonResponse({ code: 500, message: 'boom' }, 500)
          : ok([]),
      )

      await expect(
        providerWith(fetchImpl).getCandles(Instrument.of('BAC', 'USD'), Timeframe.HOUR),
      ).resolves.toEqual([])
    })
  })

  describe('URL por entorno (proxy same-origin)', () => {
    it('usa VITE_SIMPLEFX_BASE_URL como baseUrl por defecto', async () => {
      vi.stubEnv('VITE_SIMPLEFX_BASE_URL', '/sfx')
      try {
        const fetchImpl = vi.fn(async (_url: string) => ok([row(1_700_000_000)]))

        await new SimpleFXProvider({ fetch: fetchImpl }).getCandles(BTC_USD, Timeframe.HOUR)

        const url = new URL(String(vi.mocked(fetchImpl).mock.calls[0]?.[0]), 'https://app.test')
        expect(url.pathname).toBe('/sfx/api/v3/candles')
      } finally {
        vi.unstubAllEnvs()
      }
    })

    it('sin la variable usa el host directo (el baseUrl explícito sigue mandando)', async () => {
      const fetchImpl = vi.fn(async (_url: string) => ok([row(1_700_000_000)]))

      await new SimpleFXProvider({ fetch: fetchImpl }).getCandles(BTC_USD, Timeframe.HOUR)

      expect(new URL(String(vi.mocked(fetchImpl).mock.calls[0]?.[0])).origin).toBe(
        'https://candles-core.simplefx.com',
      )
    })
  })
})
