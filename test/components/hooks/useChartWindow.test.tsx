import { useCallback, useEffect, useMemo, useState } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { type WindowKind, useChartWindow } from '@/components/hooks/useChartWindow'
import { type MarketDataSource, type Status } from '@/components/hooks/useMarketData'
import { DEFAULT_INDICATOR_SETTINGS, type IndicatorSettings } from '@/components/utils/chartData'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { DEFAULT_BOX_STYLE } from '@/components/utils/boxDrawing'
import type { StoredChartUi } from '@/components/utils/chartUiStorage'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { CandleRepository } from '@/storage/candleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const ETH = Instrument.of('ETH', 'USDT')
const TF = Timeframe.HOUR
const HOUR = Timeframe.HOUR.ms
const T0 = 1_700_000_000_000

const WINDOW_KINDS: WindowKind[] = ['replay', 'testforward']

/** Serie horaria desde `T0` con los índices dados. */
function series(...indexes: number[]): Candle[] {
  return indexes.map((index) => candle(T0 + index * HOUR, 100))
}

const NO_FETCH: MarketDataProvider['getCandles'] = async () => []

/** Réplica de `useMarketData`: par activo, velas del repositorio y mensajes. */
function useHarness(seed: readonly Candle[], getCandles: MarketDataProvider['getCandles']) {
  const [repository] = useState(() => {
    const repo = new CandleRepository(new MemoryStorage())
    if (seed.length > 0) repo.save(BTC, TF, seed)
    return repo
  })
  const [instrument, setInstrument] = useState<Instrument>(BTC)
  const [timeframe] = useState<Timeframe>(TF)
  const [settings] = useState<IndicatorSettings>(DEFAULT_INDICATOR_SETTINGS)
  const [candles, setCandles] = useState<readonly Candle[]>(() => repository.find(BTC, TF))
  const [statuses, setStatuses] = useState<Status[]>([])

  const reload = useCallback(
    () => setCandles(repository.find(instrument, timeframe)),
    [repository, instrument, timeframe],
  )

  useEffect(() => {
    reload()
  }, [reload])

  const source = useMemo<MarketDataSource>(
    () => ({
      instrument,
      timeframe,
      candles,
      settings,
      repository,
      provider: { getCandles },
      reload,
      onStatus: (status) => setStatuses((previous) => [...previous, status]),
    }),
    [instrument, timeframe, candles, settings, repository, getCandles, reload],
  )

  return { source, statuses, setInstrument }
}

function renderWindow(
  kind: WindowKind,
  seed: readonly Candle[],
  getCandles = NO_FETCH,
  initial: StoredChartUi | null = null,
) {
  return renderHook(
    ({ cursor }: { cursor: number | null }) => {
      const harness = useHarness(seed, getCandles)
      const window = useChartWindow(kind, harness.source, cursor, initial)
      return { window, harness }
    },
    { initialProps: { cursor: null as number | null } },
  )
}

/** Dos ventanas compartiendo fuente (para el dedup de peticiones en vuelo). */
function renderWindows(seed: readonly Candle[], getCandles = NO_FETCH) {
  return renderHook(() => {
    const harness = useHarness(seed, getCandles)
    const chart = useChartWindow('chart', harness.source, null)
    const replay = useChartWindow('replay', harness.source, null)
    return { chart, replay, harness }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useChartWindow', () => {
  describe('exposición por tipo de ventana', () => {
    it('sin sesión, la ventana del gráfico expone la serie completa', () => {
      const { result } = renderWindow('chart', series(0, 1, 2, 3, 4))

      expect(result.current.window.candles).toHaveLength(5)
      expect(result.current.window.range).toEqual({})
      expect(result.current.window.busy).toBe(false)
      expect(result.current.window.status).toBeNull()
    })

    it.each(WINDOW_KINDS)('%s nunca expone velas más allá del cursor', (kind) => {
      const { result, rerender } = renderWindow(kind, series(0, 1, 2, 3, 4, 5, 6, 7, 8))
      expect(result.current.window.candles).toHaveLength(9)

      rerender({ cursor: 3 })

      expect(result.current.window.candles.map((candle) => candle.time)).toEqual([
        T0,
        T0 + HOUR,
        T0 + 2 * HOUR,
      ])
    })

    it('el cursor también recorta la ventana del gráfico (§7B: nada de futuro)', () => {
      const { result, rerender } = renderWindow('chart', series(0, 1, 2, 3, 4))

      rerender({ cursor: 2 })

      expect(result.current.window.candles).toHaveLength(2)
    })

    it('las líneas se calculan en la serie completa y se recortan al cursor', () => {
      const { result, rerender } = renderWindow('replay', series(0, 1, 2, 3, 4, 5, 6, 7, 8))

      rerender({ cursor: 3 })

      const values = result.current.window.lines[0]?.values ?? []
      expect(values.map((value) => value.time)).toEqual([T0, T0 + HOUR, T0 + 2 * HOUR])
    })
  })

  describe('viewport persistente', () => {
    it('setVisibleRange guarda el rango y notifica a los suscriptores', () => {
      const { result } = renderWindow('chart', series(0, 1, 2))
      const listener = vi.fn()
      const unsubscribe = result.current.window.subscribe(listener)

      act(() => {
        result.current.window.setVisibleRange({ from: T0 + HOUR, to: T0 + 2 * HOUR })
      })

      expect(result.current.window.range).toEqual({ from: T0 + HOUR, to: T0 + 2 * HOUR })
      expect(listener).toHaveBeenCalledTimes(1)

      unsubscribe()
      act(() => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 2 * HOUR })
      })
      expect(listener).toHaveBeenCalledTimes(1)
      expect(result.current.window.range).toEqual({ from: T0, to: T0 + 2 * HOUR })
    })

    it('un rango equivalente (±1 s) no notifica ni recarga', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = renderWindow('chart', series(0, 1, 7, 8), getCandles)
      const range = { from: T0, to: T0 + 8 * HOUR }
      const listener = vi.fn()
      result.current.window.subscribe(listener)

      await act(async () => {
        result.current.window.setVisibleRange(range)
      })
      const notifications = listener.mock.calls.length
      expect(getCandles).toHaveBeenCalledTimes(1)

      await act(async () => {
        result.current.window.setVisibleRange({ from: range.from + 500, to: range.to + 500 })
      })

      // El eco ni cambia el rango expuesto ni dispara otra auto-carga.
      expect(listener.mock.calls.length).toBe(notifications)
      expect(getCandles).toHaveBeenCalledTimes(1)
      expect(result.current.window.range).toEqual(range)
    })

    it('al cambiar de par el rango y los mensajes vuelven a vacío', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 4 * HOUR })
      })
      expect(result.current.window.range).toEqual({ from: T0, to: T0 + 4 * HOUR })

      act(() => {
        result.current.harness.setInstrument(ETH)
      })

      expect(result.current.window.range).toEqual({})
      expect(result.current.window.candles).toEqual([])
      expect(result.current.window.status).toBeNull()
      expect(getCandles).not.toHaveBeenCalled()
    })
  })

  describe('auto-fetch sin techos', () => {
    it('un rango ya cubierto no llama al proveedor', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 4 * HOUR })
      })

      expect(getCandles).not.toHaveBeenCalled()
      expect(result.current.window.busy).toBe(false)
    })

    it('un hueco dispara una única llamada con el rango justo', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async () => series(5, 6))
      const { result } = renderWindow('chart', series(0, 1, 2, 3, 4, 7, 8, 9), getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 9 * HOUR })
      })

      expect(getCandles).toHaveBeenCalledTimes(1)
      expect(getCandles).toHaveBeenCalledWith(BTC, TF, { from: T0 + 5 * HOUR, to: T0 + 6 * HOUR })
      await waitFor(() => expect(result.current.window.candles).toHaveLength(10))
      expect(result.current.window.status).toMatchObject({
        kind: 'success',
        text: expect.stringContaining('2 velas cargadas'),
      })
      // El mensaje también llega al área global del sidebar.
      expect(result.current.harness.statuses.at(-1)).toEqual(result.current.window.status)
    })

    // Contrato `window-pagination-plan.md` (D3): el planificador NO recorta rangos
    // cerrados — trocea el rango pedido entero en páginas de ≤ 1000. (Antes el
    // techo de 5000 lo dejaba a 5 llamadas; el ancho lo acota la ventana en T3.)
    it('trocea el rango pedido entero en páginas de ≤ 1000 velas', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = renderWindow('chart', [], getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 11_999 * HOUR })
      })

      expect(getCandles).toHaveBeenCalledTimes(12) // 12000 velas → 12 páginas, nada abandonado
      for (const [, , range] of getCandles.mock.calls) {
        const candles = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
        expect(candles).toBeLessThanOrEqual(1000)
      }
    })

    it('dos ventanas no piden el mismo trozo a la vez (dedup en vuelo)', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = renderWindows(series(0, 1, 7, 8), getCandles)
      const range = { from: T0, to: T0 + 8 * HOUR }

      await act(async () => {
        result.current.chart.setVisibleRange(range)
        result.current.replay.setVisibleRange(range)
      })

      expect(getCandles).toHaveBeenCalledTimes(1)
      expect(result.current.chart.status).toMatchObject({ kind: 'success' })
      expect(result.current.replay.status).toMatchObject({ kind: 'success' })
    })

    it('el rango a rellenar se acota al cursor: nada de futuro (§7B/§2.3)', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result, rerender } = renderWindow('chart', series(0, 1, 3, 4, 5, 6, 7, 8), getCandles)
      rerender({ cursor: 5 })

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 8 * HOUR })
      })

      expect(getCandles).toHaveBeenCalledTimes(1)
      expect(getCandles).toHaveBeenCalledWith(BTC, TF, {
        from: T0 + 2 * HOUR,
        to: T0 + 2 * HOUR + 1,
      })
      expect(result.current.window.candles).toHaveLength(5)
    })

    it('marca busy mientras carga y lo baja al terminar', async () => {
      const deferred: { release?: (candles: readonly Candle[]) => void } = {}
      const pending = new Promise<readonly Candle[]>((resolve) => {
        deferred.release = resolve
      })
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(() => pending)
      const { result } = renderWindow('chart', [], getCandles)

      act(() => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 4 * HOUR })
      })
      expect(result.current.window.busy).toBe(true)

      await act(async () => {
        deferred.release?.([])
      })
      expect(result.current.window.busy).toBe(false)
    })

    it('fallo del proveedor → status de error recuperable con reload()', async () => {
      const getCandles = vi
        .fn<MarketDataProvider['getCandles']>()
        .mockRejectedValueOnce(new Error('El exchange respondió 500'))
        .mockResolvedValueOnce(series(5, 6))
      const { result } = renderWindow('chart', series(0, 1, 7, 8), getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 8 * HOUR })
      })

      expect(result.current.window.status).toEqual({
        kind: 'error',
        text: 'El exchange respondió 500',
      })
      expect(result.current.window.candles).toHaveLength(4)

      await act(async () => {
        await result.current.window.reload()
      })

      expect(result.current.window.status).toMatchObject({
        kind: 'success',
        text: expect.stringContaining('2 velas cargadas'),
      })
      await waitFor(() => expect(result.current.window.candles).toHaveLength(6))
    })
  })
})

describe('rango inicial persistido', () => {
  /** Estado persistido con el par y los rangos dados (plan D6). */
  function chartUi(
    rangePair: string,
    ranges: Partial<Record<WindowKind, TimeRange>>,
  ): StoredChartUi {
    return {
      v: 1,
      instrument: 'BTC/USDT',
      timeframe: '1h',
      view: 'chart',
      indicators: DEFAULT_INDICATOR_SETTINGS,
      profiles: [],
      profileSettings: DEFAULT_VOLUME_PROFILE_SETTINGS,
      boxes: [],
      boxStyle: DEFAULT_BOX_STYLE,
      ranges,
      rangePair,
    }
  }

  it('el rango inicial llega al snapshot y dispara la auto-carga', async () => {
    const getCandles = vi.fn(NO_FETCH)
    const initial = chartUi('BTC/USDT:1h', { chart: { from: T0, to: T0 + 8 * HOUR } })

    const { result } = renderWindow('chart', series(0, 1), getCandles, initial)
    await act(async () => {})

    // R1: sin ensureData en el ctor, el eco de equivalentRanges impediría la
    // petición y el rango se pintaría sin datos.
    expect(result.current.window.range).toEqual({ from: T0, to: T0 + 8 * HOUR })
    expect(getCandles).toHaveBeenCalledTimes(1)
  })

  it('sin rango persistido la ventana arranca vacía y no pide nada', () => {
    const getCandles = vi.fn(NO_FETCH)

    const { result } = renderWindow('chart', series(0, 1), getCandles)

    expect(result.current.window.range).toEqual({})
    expect(getCandles).not.toHaveBeenCalled()
  })

  it('un rango de otro par no se aplica', () => {
    const getCandles = vi.fn(NO_FETCH)
    const initial = chartUi('ETH/USDT:1h', { chart: { from: T0, to: T0 + 8 * HOUR } })

    const { result } = renderWindow('chart', series(0, 1), getCandles, initial)

    expect(result.current.window.range).toEqual({})
    expect(getCandles).not.toHaveBeenCalled()
  })

  it('cada ventana solo lee el rango guardado para su tipo', () => {
    const getCandles = vi.fn(NO_FETCH)
    const initial = chartUi('BTC/USDT:1h', { chart: { from: T0, to: T0 + HOUR } })

    const { result } = renderWindow('replay', series(0, 1), getCandles, initial)

    expect(result.current.window.range).toEqual({})
    expect(getCandles).not.toHaveBeenCalled()
  })
})
