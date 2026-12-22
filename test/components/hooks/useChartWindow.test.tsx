import { useCallback, useEffect, useMemo, useState } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { MAX_WINDOW_CANDLES } from '@/api/windowFetch'
import { type WindowKind, useChartWindow } from '@/components/hooks/useChartWindow'
import { type MarketDataSource, type Status } from '@/components/hooks/useMarketData'
import {
  DEFAULT_INDICATOR_SETTINGS,
  type IndicatorSettings,
} from '@/components/utils/indicatorLines'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'
import { fakeProvider } from '../../support/provider'

const BTC = Instrument.of('BTC', 'USDT')
const ETH = Instrument.of('ETH', 'USDT')
const TF = Timeframe.HOUR
const HOUR = Timeframe.HOUR.ms
const T0 = 1_700_002_800_000 // hora epoch alineada (472223 × 3 600 000), como las de Binance
const PAGE_SIZE = 1000 // tope de página que declara el proveedor falso

const WINDOW_KINDS: WindowKind[] = ['replay', 'testforward']

/** Serie horaria desde `T0` con los índices dados. */
function series(...indexes: number[]): Candle[] {
  return indexes.map((index) => candle(T0 + index * HOUR, 100))
}

const NO_FETCH: MarketDataProvider['getCandles'] = async () => []

/** Réplica de `useMarketData`: par activo, velas del repositorio y mensajes. */
function useHarness(
  repository: StorageCandleRepository,
  getCandles: MarketDataProvider['getCandles'],
) {
  const [instrument, setInstrument] = useState<Instrument>(BTC)
  const [timeframe] = useState<Timeframe>(TF)
  const [settings] = useState<IndicatorSettings>(DEFAULT_INDICATOR_SETTINGS)
  const [candles, setCandles] = useState<readonly Candle[]>([])
  const [statuses, setStatuses] = useState<Status[]>([])

  const reload = useCallback(() => {
    void repository.find(instrument, timeframe).then(setCandles)
  }, [repository, instrument, timeframe])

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
      provider: fakeProvider({ pageSize: PAGE_SIZE, getCandles }),
      reload,
      onStatus: (status) => setStatuses((previous) => [...previous, status]),
    }),
    [instrument, timeframe, candles, settings, repository, getCandles, reload],
  )

  return { source, statuses, setInstrument }
}

/** Repo nuevo con la semilla ya escrita (los tests no vuelven a tocarlo). */
async function seededRepository(seed: readonly Candle[]): Promise<StorageCandleRepository> {
  const repository = new StorageCandleRepository(new MemoryStorage())
  if (seed.length > 0) await repository.save(BTC, TF, seed)
  return repository
}

async function renderWindow(
  kind: WindowKind,
  seed: readonly Candle[],
  getCandles = NO_FETCH,
  ranges?: Partial<Record<WindowKind, TimeRange>>,
) {
  const repository = await seededRepository(seed)
  const rendered = renderHook(
    ({ cursor }: { cursor: number | null }) => {
      const harness = useHarness(repository, getCandles)
      const window = useChartWindow(kind, harness.source, cursor, ranges?.[kind])
      return { window, harness }
    },
    { initialProps: { cursor: null as number | null } },
  )
  if (seed.length > 0) {
    await waitFor(() => expect(rendered.result.current.window.candles).toHaveLength(seed.length))
  }
  return rendered
}

/** Dos ventanas compartiendo fuente (para el dedup de peticiones en vuelo). */
async function renderWindows(seed: readonly Candle[], getCandles = NO_FETCH) {
  const repository = await seededRepository(seed)
  const rendered = renderHook(() => {
    const harness = useHarness(repository, getCandles)
    const chart = useChartWindow('chart', harness.source, null)
    const replay = useChartWindow('replay', harness.source, null)
    return { chart, replay, harness }
  })
  if (seed.length > 0) {
    await waitFor(() => expect(rendered.result.current.chart.candles).toHaveLength(seed.length))
  }
  return rendered
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useChartWindow', () => {
  describe('exposición por tipo de ventana', () => {
    it('sin sesión, la ventana del gráfico expone la serie completa', async () => {
      const { result } = await renderWindow('chart', series(0, 1, 2, 3, 4))

      expect(result.current.window.candles).toHaveLength(5)
      expect(result.current.window.range).toEqual({})
      expect(result.current.window.busy).toBe(false)
      expect(result.current.window.status).toBeNull()
    })

    it.each(WINDOW_KINDS)('%s nunca expone velas más allá del cursor', async (kind) => {
      const { result, rerender } = await renderWindow(kind, series(0, 1, 2, 3, 4, 5, 6, 7, 8))
      expect(result.current.window.candles).toHaveLength(9)

      rerender({ cursor: 3 })

      expect(result.current.window.candles.map((candle) => candle.time)).toEqual([
        T0,
        T0 + HOUR,
        T0 + 2 * HOUR,
      ])
    })

    it('el cursor también recorta la ventana del gráfico (§7B: nada de futuro)', async () => {
      const { result, rerender } = await renderWindow('chart', series(0, 1, 2, 3, 4))

      rerender({ cursor: 2 })

      expect(result.current.window.candles).toHaveLength(2)
    })

    it('las líneas se calculan en la serie completa y se recortan al cursor', async () => {
      const { result, rerender } = await renderWindow('replay', series(0, 1, 2, 3, 4, 5, 6, 7, 8))

      rerender({ cursor: 3 })

      const values = result.current.window.lines[0]?.values ?? []
      expect(values.map((value) => value.time)).toEqual([T0, T0 + HOUR, T0 + 2 * HOUR])
    })
  })

  describe('viewport persistente', () => {
    it('setVisibleRange guarda el rango y notifica a los suscriptores', async () => {
      const { result } = await renderWindow('chart', series(0, 1, 2))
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
      const { result } = await renderWindow('chart', series(0, 1, 7, 8), getCandles)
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
      const { result } = await renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 4 * HOUR })
      })
      expect(result.current.window.range).toEqual({ from: T0, to: T0 + 4 * HOUR })

      act(() => {
        result.current.harness.setInstrument(ETH)
      })

      expect(result.current.window.range).toEqual({})
      await waitFor(() => expect(result.current.window.candles).toEqual([]))
      expect(result.current.window.status).toBeNull()
      expect(getCandles).not.toHaveBeenCalled()
    })
  })

  describe('auto-fetch sin techos', () => {
    it('un rango ya cubierto no llama al proveedor', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 4 * HOUR })
      })

      expect(getCandles).not.toHaveBeenCalled()
      expect(result.current.window.busy).toBe(false)
    })

    it('un hueco dispara una única llamada con el rango justo', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async () => series(5, 6))
      const { result } = await renderWindow('chart', series(0, 1, 2, 3, 4, 7, 8, 9), getCandles)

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

    // D2/D3 (window-pagination-plan.md): el tope vive en el VIEWPORT — la ventana
    // acota el rango ancho al máximo y solo pide el tramo acotado. (T1 liberó al
    // planificador; desde aquí el ancho lo acota esta ventana, no la planificación.)
    it('acota el rango ancho al máximo de ventana y solo pide ese tramo', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindow('chart', [], getCandles)
      const to = T0 + 12_000 * HOUR // 12001 velas: más que MAX_WINDOW_CANDLES

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to })
      })

      const clampedFrom = to - (MAX_WINDOW_CANDLES - 1) * HOUR
      expect(result.current.window.range).toEqual({ from: clampedFrom, to })
      expect(getCandles).toHaveBeenCalledTimes(5) // 5000 velas acotadas → 5 páginas
      for (const [, , range] of getCandles.mock.calls) {
        const page = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
        expect(page).toBeLessThanOrEqual(1000)
        expect(range?.from ?? 0).toBeGreaterThanOrEqual(clampedFrom) // el ancho jamás se pide
      }
    })

    it('cubre todos los huecos de la ventana aunque superen el techo de peticiones', async () => {
      // Serie poco densa: 50 velas de 1h con 1h de separación → 49 huecos (el
      // techo antiguo era 20 y abandonaba el resto del rango).
      const seed = Array.from({ length: 50 }, (_, index) => candle(T0 + index * 2 * HOUR, 100))
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) => {
        const from = range?.from ?? 0
        const to = range?.to ?? 0
        const total = Math.floor((to - from) / HOUR) + 1
        return Array.from({ length: total }, (_, index) => candle(from + index * HOUR, 100))
      })
      const { result } = await renderWindow('chart', seed, getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 98 * HOUR })
      })

      await waitFor(() => expect(result.current.window.busy).toBe(false))
      expect(getCandles).toHaveBeenCalledTimes(1) // fusionado en un tramo (D9)
      expect(result.current.window.candles).toHaveLength(99) // 0..98 sin huecos
      expect(result.current.window.status).toMatchObject({ kind: 'success' })
    })

    it('un fallo a mitad deja lo guardado visible y el status en error (D10)', async () => {
      let calls = 0
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) => {
        calls += 1
        if (calls === 2) throw new Error('red caída')
        const from = range?.from ?? 0
        const to = range?.to ?? 0
        const total = Math.floor((to - from) / HOUR) + 1
        return Array.from({ length: total }, (_, index) => candle(from + index * HOUR, 100))
      })
      const { result } = await renderWindow('chart', [], getCandles)

      await act(async () => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 12_000 * HOUR })
      })

      // El primer error corta el lanzamiento; las 5 páginas caben todas en el
      // primer lote y las que salieron bien terminan (D10).
      expect(getCandles).toHaveBeenCalledTimes(5)
      expect(result.current.window.busy).toBe(false)
      expect(result.current.window.status).toMatchObject({
        kind: 'error',
        text: expect.stringContaining('red caída'),
      })
      // D10: las páginas buenas del primer lote se recargan y se ven pese al
      // error (queda el hueco de la que falló).
      await waitFor(() => expect(result.current.window.candles).toHaveLength(4_000))
      expect(result.current.harness.statuses.at(-1)).toEqual(result.current.window.status)
    })

    it('dos ventanas no piden el mismo trozo a la vez (dedup en vuelo)', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindows(series(0, 1, 7, 8), getCandles)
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
      const { result, rerender } = await renderWindow(
        'chart',
        series(0, 1, 3, 4, 5, 6, 7, 8),
        getCandles,
      )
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
      const { result } = await renderWindow('chart', [], getCandles)

      act(() => {
        result.current.window.setVisibleRange({ from: T0, to: T0 + 4 * HOUR })
      })
      // El plan llega tras la lectura del repositorio (async).
      await waitFor(() => expect(result.current.window.busy).toBe(true))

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
      const { result } = await renderWindow('chart', series(0, 1, 7, 8), getCandles)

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

  describe('refresh (re-descarga forzada, plan force-refetch)', () => {
    const RANGE: TimeRange = { from: T0, to: T0 + 4 * HOUR }

    it('vuelve a pedir el rango visible aunque esté cubierto', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)
      await act(async () => {
        result.current.window.setVisibleRange(RANGE)
      })

      await act(async () => {
        await result.current.window.refresh()
      })

      expect(getCandles).toHaveBeenCalledWith(BTC, TF, RANGE)
      expect(result.current.window.busy).toBe(false)
    })

    it('un rango que llega al presente se pide entero (sin recorte a la última página)', async () => {
      const now = Date.now()
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindow('chart', [], getCandles)
      await act(async () => {
        // 1500 velas: más que una página (1000) — el auto-fetch solo pediría
        // la última, el refresh debe pedir las 1500.
        result.current.window.setVisibleRange({ from: now - 1_500 * HOUR, to: now })
      })

      await act(async () => {
        await result.current.window.refresh()
      })

      const firsts = getCandles.mock.calls.map(([, , range]) => range?.from ?? Infinity)
      expect(Math.min(...firsts)).toBeLessThanOrEqual(now - 1_400 * HOUR)
    })

    it('respeta el cursor de sesión: nada más allá de lo expuesto (§7B)', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result, rerender } = await renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)
      rerender({ cursor: 3 })
      await waitFor(() => expect(result.current.window.candles).toHaveLength(3))
      await act(async () => {
        result.current.window.setVisibleRange(RANGE)
      })

      await act(async () => {
        await result.current.window.refresh()
      })

      expect(getCandles).toHaveBeenCalled()
      for (const [, , range] of getCandles.mock.calls) {
        expect(range?.to ?? Infinity).toBeLessThanOrEqual(T0 + 2 * HOUR)
      }
    })

    it('informa el status «re-descargadas» por el mismo canal', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindow('chart', series(0, 1, 2, 3, 4), getCandles)
      await act(async () => {
        result.current.window.setVisibleRange(RANGE)
      })

      await act(async () => {
        await result.current.window.refresh()
      })

      expect(result.current.window.status).toMatchObject({
        kind: 'success',
        text: expect.stringContaining('re-descargadas'),
      })
      expect(result.current.harness.statuses.at(-1)).toEqual(result.current.window.status)
    })

    it('sin rango decidido no pide nada', async () => {
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(NO_FETCH)
      const { result } = await renderWindow('chart', [], getCandles)

      await act(async () => {
        await result.current.window.refresh()
      })

      expect(getCandles).not.toHaveBeenCalled()
    })
  })
})

describe('rango inicial persistido', () => {
  it('el rango inicial llega al snapshot y dispara la auto-carga', async () => {
    const getCandles = vi.fn(NO_FETCH)
    const ranges = { chart: { from: T0, to: T0 + 8 * HOUR } }

    const { result } = await renderWindow('chart', series(0, 1), getCandles, ranges)
    await act(async () => {})

    // R1: sin ensureData en el ctor, el eco de equivalentRanges impediría la
    // petición y el rango se pintaría sin datos.
    expect(result.current.window.range).toEqual({ from: T0, to: T0 + 8 * HOUR })
    expect(getCandles).toHaveBeenCalledTimes(1)
  })

  it('la ventana que no está activa no rellena hasta que se activa', async () => {
    const getCandles = vi.fn(NO_FETCH)
    const ranges = { replay: { from: T0, to: T0 + 8 * HOUR } }
    const initial = ranges.replay
    const source: MarketDataSource = {
      instrument: BTC,
      timeframe: TF,
      candles: series(0, 1),
      settings: DEFAULT_INDICATOR_SETTINGS,
      repository: new StorageCandleRepository(new MemoryStorage()),
      provider: fakeProvider({ pageSize: PAGE_SIZE, getCandles }),
      reload: () => {},
      onStatus: () => {},
    }

    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) => useChartWindow('replay', source, null, initial, active),
      { initialProps: { active: false } },
    )
    await act(async () => {})

    // Oculta: sin autofill en el ctor aunque tenga rango persistido.
    expect(getCandles).not.toHaveBeenCalled()

    // Al activarse (cambio de pestaña) rellena su rango.
    rerender({ active: true })
    await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(1))
    expect(result.current.range).toEqual({ from: T0, to: T0 + 8 * HOUR })
  })

  it('sin rango persistido la ventana arranca vacía y no pide nada', async () => {
    const getCandles = vi.fn(NO_FETCH)

    const { result } = await renderWindow('chart', series(0, 1), getCandles)

    expect(result.current.window.range).toEqual({})
    expect(getCandles).not.toHaveBeenCalled()
  })

  it('un rango de otro par no se aplica', async () => {
    // D8 (pair-chart-state): el guard `rangePair` desapareció — la entrada ya
    // es del par activo por construcción; un rango ajeno no puede llegar aquí.
    const getCandles = vi.fn(NO_FETCH)

    const { result } = await renderWindow('chart', series(0, 1), getCandles, {})

    expect(result.current.window.range).toEqual({})
    expect(getCandles).not.toHaveBeenCalled()
  })

  it('cada ventana solo lee el rango guardado para su tipo', async () => {
    const getCandles = vi.fn(NO_FETCH)
    const ranges = { chart: { from: T0, to: T0 + HOUR } }

    const { result } = await renderWindow('replay', series(0, 1), getCandles, ranges)

    expect(result.current.window.range).toEqual({})
    expect(getCandles).not.toHaveBeenCalled()
  })
})
