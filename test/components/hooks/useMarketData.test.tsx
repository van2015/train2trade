import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { type MarketDataSource, useMarketData } from '@/components/hooks/useMarketData'
import type { StoredChartUi } from '@/components/utils/chartUiStorage'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_BOX_STYLE, nextBoxId, type ChartBox } from '@/components/utils/boxDrawing'
import { nextProfileId } from '@/components/utils/profileDrawing'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const PAGE_SIZE = 1000 // tope de página que declara el proveedor falso
const NO_PROVIDER: MarketDataProvider = { pageSize: PAGE_SIZE, getCandles: async () => [] }

const FROM = 1_700_000_000_000
const box = (id: string): ChartBox => ({
  id,
  from: FROM,
  to: FROM + 3_600_000,
  top: 120,
  bottom: 90,
  style: DEFAULT_BOX_STYLE,
})

const INITIAL: StoredChartUi = {
  v: 1,
  instrument: 'ETH/USDT',
  timeframe: '15m',
  view: 'chart',
  indicators: {
    sma: { enabled: false, period: 55 },
    ema: { enabled: true, period: 9 },
    rsi: { enabled: false, period: 14 },
    lowestLow: { enabled: true, period: 30 },
  },
  profiles: [{ id: 'vp3', from: FROM, to: FROM + 3_600_000 }],
  profileSettings: { ...DEFAULT_VOLUME_PROFILE_SETTINGS, rows: 96, placement: 'right' },
  boxes: [box('box1'), box('box7')],
  boxStyle: { ...DEFAULT_BOX_STYLE, fill: '#00ff00' },
  ranges: {},
  rangePair: 'ETH/USDT:15m',
}

/** Serie regular del par activo: `count` velas separadas un `timeframe`. */
async function seed(
  repository: StorageCandleRepository,
  timeframe: Timeframe,
  count: number,
): Promise<void> {
  await repository.save(
    BTC,
    timeframe,
    Array.from({ length: count }, (_, index) =>
      candle(1_700_000_000_000 + index * timeframe.ms, 100),
    ),
  )
}

describe('useMarketData', () => {
  it('el par y sus velas cambian juntos: ninguna fuente expuesta mezcla timeframe y serie', async () => {
    const repository = new StorageCandleRepository(new MemoryStorage())
    await seed(repository, Timeframe.HOUR, 10)
    await seed(repository, Timeframe.MINUTE, 10)

    const seen: MarketDataSource[] = []
    const { result } = renderHook(() => {
      const data = useMarketData({ repository, provider: NO_PROVIDER })
      seen.push(data.source)
      return data
    })

    act(() => {
      result.current.onTimeframeChange(Timeframe.MINUTE)
    })
    await waitFor(() => expect(result.current.candles).toHaveLength(10))

    // Cada render publica un `source` coherente: la separación entre velas es la
    // del timeframe que dice representar (si no, una ventana planea «huecos» que
    // no existen y el auto-fetch dispara una lluvia de peticiones).
    for (const source of seen) {
      const [first, second] = source.candles
      if (first === undefined || second === undefined) continue
      const spacing = second.time - first.time
      expect(spacing, `fuente con timeframe ${source.timeframe}`).toBe(source.timeframe.ms)
    }

    expect(result.current.source.timeframe).toBe(Timeframe.MINUTE)
    expect(result.current.candles).toHaveLength(10)
    expect(result.current.source.candles).toBe(result.current.candles)
  })

  it('un almacenamiento de velas corrupto deja la serie vacía y avisa en el status', async () => {
    const storage = new MemoryStorage()
    storage.setItem('candles:BTC/USDT:1h', '{no es json')
    const repository = new StorageCandleRepository(storage)

    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    await waitFor(() =>
      expect(result.current.status).toEqual({
        kind: 'error',
        text: 'Datos corruptos en "candles:BTC/USDT:1h": el JSON no es válido',
      }),
    )
    expect(result.current.candles).toEqual([])
  })

  it('sin estado persistido arranca con los defaults actuales', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: null }),
    )

    expect(result.current.instrument.toString()).toBe('BTC/USDT')
    expect(result.current.timeframe).toBe(Timeframe.HOUR)
    expect(result.current.settings).toEqual(DEFAULT_INDICATOR_SETTINGS)
    expect(result.current.drawings.profileSettings).toEqual(DEFAULT_VOLUME_PROFILE_SETTINGS)
    expect(result.current.drawings.boxes).toEqual([])
    expect(result.current.drawings.profiles).toEqual([])
    expect(result.current.drawings.boxStyle).toEqual(DEFAULT_BOX_STYLE)
  })

  it('con estado persistido restaura par, indicadores, cajas, perfiles y estilos', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: INITIAL }),
    )

    expect(result.current.instrument.toString()).toBe('ETH/USDT')
    expect(result.current.timeframe).toBe(Timeframe.from('15m'))
    expect(result.current.settings).toEqual(INITIAL.indicators)
    expect(result.current.drawings.profileSettings).toEqual(INITIAL.profileSettings)
    expect(result.current.drawings.boxStyle).toEqual(INITIAL.boxStyle)
    expect(result.current.drawings.boxes).toEqual(INITIAL.boxes)
    expect(result.current.drawings.profiles).toEqual(INITIAL.profiles)
  })

  it('las herramientas de dibujo no se restauran: son estado de sesión', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: INITIAL }),
    )

    expect(result.current.drawings.tool).toBeNull()
    expect(result.current.drawings.selectedBoxId).toBeNull()

    // Armar desde la toolbar y deseleccionar: una sola herramienta a la vez (D6).
    act(() => result.current.drawings.onToolChange('profile'))
    expect(result.current.drawings.tool).toBe('profile')
    expect(result.current.drawings.selectedBoxId).toBeNull()

    act(() => result.current.drawings.onToolChange(null))
    expect(result.current.drawings.tool).toBeNull()
  })

  it('adelanta las secuencias de ids para que no colisionen con las nuevas', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())

    renderHook(() => useMarketData({ repository, provider: NO_PROVIDER, initial: INITIAL }))

    expect(nextBoxId()).toBe('box8')
    expect(nextProfileId()).toBe('vp4')
  })

  it('solo hay un dibujo seleccionado a la vez (perfil y caja se excluyen)', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())
    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    act(() => result.current.drawings.onSelectedProfileChange('vp1'))
    expect(result.current.drawings.selectedProfileId).toBe('vp1')
    expect(result.current.drawings.selectedBoxId).toBeNull()

    act(() => result.current.drawings.onSelectedBoxChange('box1'))
    expect(result.current.drawings.selectedBoxId).toBe('box1')
    expect(result.current.drawings.selectedProfileId).toBeNull()
  })

  it('al borrar el perfil seleccionado queda deseleccionado', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())
    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    act(() => result.current.drawings.onSelectedProfileChange('vp1'))
    act(() => result.current.drawings.onProfilesChange([{ id: 'vp2', from: 1, to: 2 }]))

    expect(result.current.drawings.selectedProfileId).toBeNull()
  })

  it('un initial sin campos cae en defaults en lugar de romper', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())
    const partial = { v: 1 } as unknown as StoredChartUi

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: partial }),
    )

    expect(result.current.settings).toEqual(DEFAULT_INDICATOR_SETTINGS)
    expect(result.current.drawings.boxes).toEqual([])
    expect(result.current.drawings.profiles).toEqual([])
    expect(result.current.instrument.toString()).toBe('BTC/USDT')
    expect(result.current.timeframe).toBe(Timeframe.HOUR)
  })

  describe('onFetch (botón «Descargar velas»)', () => {
    const HOUR = Timeframe.HOUR.ms
    /** Hora epoch alineada (472223 × 3 600 000): las páginas se alinean a la rejilla (T1). */
    const ALIGNED = 1_700_002_800_000

    /** Velas horarias que devolvería el proveedor para un rango alineado. */
    function hourly(range?: TimeRange): ReturnType<typeof candle>[] {
      if (range?.from === undefined || range?.to === undefined) return []
      const from = range.from
      const total = Math.floor((range.to - from) / HOUR) + 1
      return Array.from({ length: total }, (_, index) => candle(from + index * HOUR, 100))
    }

    it('un rango mayor que 1000 velas se pagina hasta cubrirlo (D1)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range) =>
        hourly(range),
      )
      const { result } = renderHook(() =>
        useMarketData({ repository, provider: { pageSize: PAGE_SIZE, getCandles } }),
      )

      await act(async () => {
        await result.current.onFetch({ from: ALIGNED, to: ALIGNED + 11_999 * HOUR })
      })

      expect(getCandles).toHaveBeenCalledTimes(12) // 12000 velas → 12 páginas, sin techo
      expect(await repository.count(BTC, Timeframe.HOUR)).toBe(12_000) // cobertura total
      expect(result.current.status).toMatchObject({
        kind: 'success',
        text: expect.stringContaining('12000 velas descargadas'),
      })
      expect(result.current.busy).toBe(false)
    })

    // D5 (revisado con el usuario, 2026-11-30): sin fechas → las últimas
    // `pageSize` velas (1000) = una sola página; la ventana completa el resto
    // al acercarse a ella (zoom/pan + auto-carga).
    it('sin fechas descarga las últimas pageSize velas que falten (D5)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async () => [])
      const { result } = renderHook(() =>
        useMarketData({ repository, provider: { pageSize: PAGE_SIZE, getCandles } }),
      )

      await act(async () => {
        await result.current.onFetch(undefined)
      })

      expect(getCandles).toHaveBeenCalledTimes(1) // ancho de una página
      const now = Date.now()
      const beforeWindow = now - PAGE_SIZE * HOUR
      for (const [, , range] of getCandles.mock.calls) {
        expect(range?.to ?? Infinity).toBeLessThanOrEqual(now) // D8: sin futuro
        expect(range?.from ?? 0).toBeGreaterThan(beforeWindow) // anclado al presente
        const page = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
        expect(page).toBeLessThanOrEqual(PAGE_SIZE)
      }
      expect(result.current.busy).toBe(false)
    })

    it('un rango ya cubierto no llama al proveedor y lo dice en el status (D1)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      await seed(repository, Timeframe.HOUR, 5)
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async () => [])
      const { result } = renderHook(() =>
        useMarketData({ repository, provider: { pageSize: PAGE_SIZE, getCandles } }),
      )

      await act(async () => {
        await result.current.onFetch({ from: FROM, to: FROM + 4 * HOUR })
      })

      expect(getCandles).not.toHaveBeenCalled()
      expect(result.current.status).toMatchObject({
        kind: 'success',
        text: expect.stringContaining('todo cubierto'),
      })
      expect(result.current.busy).toBe(false)
    })

    it('una cuota al guardar detiene la descarga y la explica (D4)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      vi.spyOn(repository, 'save').mockImplementationOnce(() => {
        throw new DOMException('full', 'QuotaExceededError')
      })
      const getCandles = vi.fn<MarketDataProvider['getCandles']>(async () => [candle(FROM, 100)])
      const { result } = renderHook(() =>
        useMarketData({ repository, provider: { pageSize: PAGE_SIZE, getCandles } }),
      )

      await act(async () => {
        await result.current.onFetch({ from: FROM, to: FROM + 4 * HOUR })
      })

      expect(getCandles).toHaveBeenCalledTimes(1) // para en la primera página
      expect(result.current.status).toMatchObject({
        kind: 'error',
        text: expect.stringContaining('Almacenamiento lleno'),
      })
      expect(result.current.busy).toBe(false)
    })
  })
})
