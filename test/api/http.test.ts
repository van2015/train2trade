import { afterEach, describe, expect, it, vi } from 'vitest'
import { getJson } from '@/api/http'
import { MarketDataError } from '@/api/marketDataProvider'
import { jsonResponse } from '../support/api'

const URL_UNDER_TEST = 'https://exchange.test/data'

describe('getJson', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('devuelve el cuerpo ya parseado cuando todo va bien', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ rows: 1 }))

    const body = await getJson(URL_UNDER_TEST, {
      baseUrl: 'https://exchange.test',
      fetch: fetchImpl,
    })

    expect(body).toEqual({ rows: 1 })
    expect(fetchImpl).toHaveBeenCalledWith(URL_UNDER_TEST)
  })

  it('usa el `fetch` global cuando no se inyecta ninguno', async () => {
    const globalFetch = vi.fn(async () => jsonResponse([1, 2]))
    vi.stubGlobal('fetch', globalFetch)

    const body = await getJson(URL_UNDER_TEST, { baseUrl: 'https://exchange.test' })

    expect(body).toEqual([1, 2])
    expect(globalFetch).toHaveBeenCalledWith(URL_UNDER_TEST)
  })

  it('la red caída → MarketDataError que cita el host', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })

    const failure = getJson(URL_UNDER_TEST, {
      baseUrl: 'https://exchange.test',
      fetch: fetchImpl,
    })

    await expect(failure).rejects.toThrow(MarketDataError)
    await expect(failure).rejects.toThrow(/exchange\.test/)
  })

  it('HTTP de error → MarketDataError con el detalle que describe el cuerpo', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ msg: 'Invalid symbol.' }, 400))

    const failure = getJson(URL_UNDER_TEST, {
      baseUrl: 'https://exchange.test',
      fetch: fetchImpl,
      describeErrorBody: (body) => (body as { msg: string }).msg,
    })

    await expect(failure).rejects.toThrow(/400/)
    await expect(failure).rejects.toThrow(/Invalid symbol/)
  })

  it('HTTP de error sin descripción → MarketDataError con el status solo', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse('oops', 503))

    const failure = getJson(URL_UNDER_TEST, {
      baseUrl: 'https://exchange.test',
      fetch: fetchImpl,
    })

    await expect(failure).rejects.toThrow(MarketDataError)
    await expect(failure).rejects.toThrow(/503/)
    await expect(failure).rejects.not.toThrow(/oops/)
  })

  it('un cuerpo de error ilegible o una descripción fallida no rompe el fallo', async () => {
    const notJson = vi.fn(async () => new Response('sin JSON', { status: 502 }))
    const throws = vi.fn(async () => jsonResponse({ weird: true }, 500))

    await expect(
      getJson(URL_UNDER_TEST, {
        baseUrl: 'https://exchange.test',
        fetch: notJson,
        describeErrorBody: (body) => JSON.stringify(body),
      }),
    ).rejects.toThrow(/502/)

    await expect(
      getJson(URL_UNDER_TEST, {
        baseUrl: 'https://exchange.test',
        fetch: throws,
        describeErrorBody: () => {
          throw new Error('descripción rota')
        },
      }),
    ).rejects.toThrow(/500/)
  })

  it('un cuerpo que no es JSON válido → MarketDataError', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>', { status: 200 }))

    const failure = getJson(URL_UNDER_TEST, {
      baseUrl: 'https://exchange.test',
      fetch: fetchImpl,
    })

    await expect(failure).rejects.toThrow(MarketDataError)
    await expect(failure).rejects.toThrow(/JSON/)
  })
})
