import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import type { VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import { useProfileSeries } from '@/components/hooks/useProfileSeries'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { candle } from '../../support/candles'
import { fakeRepository } from '../../support/repository'
import { fakeProvider } from '../../support/provider'

const BTC = Instrument.of('BTC', 'USDT')
const T0 = 1_700_002_800_000 // hora epoch alineada, como las de Binance
const HOUR = Timeframe.HOUR.ms
const MINUTE = Timeframe.MINUTE.ms

/** Rango de 2 h a partir de `T0`: 120 velas de 1m, por debajo del tope. */
const SPEC: VolumeProfileSpec = { id: 'vp1', from: T0, to: T0 + HOUR, toExclusive: T0 + 2 * HOUR }

/** Serie horaria expuesta de `count` velas desde `T0`. */
function hourly(count: number): Candle[] {
  return Array.from({ length: count }, (_, index) => candle(T0 + index * HOUR, 100))
}

/** Proveedor que sirve velas de 1m para el rango pedido. */
function minuteProvider() {
  return fakeProvider({
    getCandles: vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range?: TimeRange) => {
      const { from, to } = range ?? {}
      if (from === undefined || to === undefined) return []
      const count = Math.floor((to - from) / MINUTE) + 1
      return Array.from({ length: count }, (_, index) => candle(from + index * MINUTE, 100))
    }),
  })
}

interface HookProps {
  profiles: readonly VolumeProfileSpec[]
  exposed: readonly Candle[]
  enabled: boolean
}

interface SetupOptions {
  repository?: ReturnType<typeof fakeRepository>
  provider?: ReturnType<typeof minuteProvider>
  profiles?: readonly VolumeProfileSpec[]
  exposed?: readonly Candle[]
  enabled?: boolean
}

function setup({
  repository = fakeRepository(),
  provider = minuteProvider(),
  profiles = [SPEC],
  exposed = hourly(5),
  enabled = true,
}: SetupOptions = {}) {
  const source = { instrument: BTC, repository, provider }
  const utils = renderHook((props: HookProps) => useProfileSeries({ source, ...props }), {
    initialProps: { profiles, exposed, enabled },
  })
  /** Lecturas con rango (las que hace el hook; `fetchMissing` lee sin rango). */
  const rangedReads = () => repository.find.mock.calls.filter(([, , range]) => range !== undefined)
  return { ...utils, repository, provider, rangedReads }
}

describe('useProfileSeries', () => {
  it('descarga la temporalidad de cálculo del rango y devuelve su serie', async () => {
    const { result, provider, rangedReads } = setup()

    await waitFor(() => expect(result.current.size).toBe(1))

    // 2 h en velas de 1m (la más fina que cabe): es lo que pide el plan D2.
    const [, timeframe] = provider.getCandles.mock.calls[0] ?? []
    expect(timeframe).toBe(Timeframe.MINUTE)
    expect(rangedReads()[0]?.[2]).toEqual({ from: SPEC.from, to: SPEC.toExclusive - 1 })
    expect(result.current.get('vp1')).toHaveLength(120)
  })

  it('si el repositorio ya tiene el rango no vuelve a pedir', async () => {
    const seed = Array.from({ length: 120 }, (_, index) => candle(T0 + index * MINUTE, 100))
    const { result, provider } = setup({ repository: fakeRepository(seed) })

    await waitFor(() => expect(result.current.size).toBe(1))

    expect(provider.getCandles).not.toHaveBeenCalled()
    expect(result.current.get('vp1')).toHaveLength(120)
  })

  it('no pide ni pinta más allá de las velas expuestas (anti-futuro)', async () => {
    // El rango dibujado se aleja del final de la serie expuesta (p. ej. en una
    // sesión con cursor): el periodo se corta en el fin de la última vela conocida.
    const far: VolumeProfileSpec = {
      id: 'vp1',
      from: T0,
      to: T0 + 5 * HOUR,
      toExclusive: T0 + 6 * HOUR,
    }
    const { result, provider, rangedReads } = setup({ profiles: [far], exposed: hourly(3) })

    await waitFor(() => expect(result.current.size).toBe(1))

    // Exposición: T0, +1 h, +2 h → el periodo termina en +3 h (fin de su periodo).
    expect(rangedReads()[0]?.[2]).toEqual({ from: T0, to: T0 + 3 * HOUR - 1 })
    const served = provider.getCandles.mock.calls[0]?.[2]
    expect(served?.to).toBeLessThan(T0 + 3 * HOUR)
    for (const entry of result.current.get('vp1') ?? []) {
      expect(entry.time).toBeLessThan(T0 + 3 * HOUR)
    }
  })

  it('la ventana de cálculo no depende de la granularidad de las velas expuestas', async () => {
    const fine = Array.from({ length: 241 }, (_, index) => candle(T0 + index * MINUTE, 100))
    const coarse = setup({ exposed: hourly(5) })
    const granular = setup({ exposed: fine })

    await waitFor(() => expect(coarse.result.current.size).toBe(1))
    await waitFor(() => expect(granular.result.current.size).toBe(1))

    expect(coarse.provider.getCandles.mock.calls[0]).toEqual(
      granular.provider.getCandles.mock.calls[0],
    )
  })

  it('crecer la serie expuesta no vuelve a planificar ni a leer', async () => {
    const { result, provider, rangedReads, rerender } = setup({ exposed: hourly(5) })
    await waitFor(() => expect(result.current.size).toBe(1))

    rerender({ profiles: [SPEC], exposed: hourly(9), enabled: true })
    rerender({ profiles: [SPEC], exposed: hourly(12), enabled: true })
    await waitFor(() => expect(rangedReads()).toHaveLength(1))

    expect(provider.getCandles).toHaveBeenCalledTimes(1)
  })

  it('un fallo de red deja el perfil sin serie (fallback, sin lanzar)', async () => {
    const provider = fakeProvider({
      getCandles: vi.fn<MarketDataProvider['getCandles']>(async () => {
        throw new Error('red caída')
      }),
    })
    const { result, rangedReads } = setup({ provider })

    // La pasada termina (lee tras el fetch) pero no registra serie: se pinta
    // con las velas del gráfico (D7).
    await waitFor(() => expect(rangedReads()).toHaveLength(1))

    expect(result.current.size).toBe(0)
  })

  it('los specs borrados salen del mapa', async () => {
    const { result, rerender } = setup()
    await waitFor(() => expect(result.current.size).toBe(1))

    rerender({ profiles: [], exposed: hourly(5), enabled: true })

    expect(result.current.size).toBe(0)
  })

  it('desactivado no pide ni lee nada', () => {
    const { result, provider, rangedReads } = setup({ enabled: false })

    expect(result.current.size).toBe(0)
    expect(provider.getCandles).not.toHaveBeenCalled()
    expect(rangedReads()).toHaveLength(0)
  })
})
