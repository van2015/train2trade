import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CHART_UI_KEY, pairChartKey, type ChartUiPieces } from '@/components/utils/chartUiStorage'
import { useChartUiPersistence } from '@/components/hooks/useChartUiPersistence'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_BOX_STYLE } from '@/components/utils/boxDrawing'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { MemoryStorage } from '../../support/memoryStorage'

/**
 * Almacén que cuenta las escrituras (el debounce se mide en llamadas). Cada
 * `save` escribe **dos claves** — sesión y contenido del par (D1) — así que
 * cada ciclo de debounce suma 2.
 */
class CountingStorage extends MemoryStorage {
  writes = 0

  override setItem(key: string, value: string): void {
    this.writes += 1
    super.setItem(key, value)
  }
}

const BTC = Instrument.of('BTC', 'USDT')
const ETH = Instrument.of('ETH', 'USDT')

const PIECES: ChartUiPieces = {
  instrument: BTC,
  timeframe: Timeframe.HOUR,
  view: 'chart',
  indicators: DEFAULT_INDICATOR_SETTINGS,
  profiles: [],
  profileSettings: DEFAULT_VOLUME_PROFILE_SETTINGS,
  boxes: [],
  boxStyle: DEFAULT_BOX_STYLE,
  providerId: 'binance',
  ranges: {},
}

function storedView(storage: MemoryStorage): unknown {
  const raw = storage.getItem(CHART_UI_KEY)
  return raw === null ? null : (JSON.parse(raw) as { view: string }).view
}

function storedIndicators(storage: MemoryStorage, key = pairChartKey(BTC, 'binance')): unknown {
  const raw = storage.getItem(key)
  return raw === null ? null : (JSON.parse(raw) as { indicators: unknown }).indicators
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useChartUiPersistence', () => {
  it('escribe tras 300 ms desde el último cambio y no antes', () => {
    vi.useFakeTimers()
    const storage = new CountingStorage()
    const { rerender } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    // El arranque solo carga: no reescribe lo que acaba de leer.
    expect(storage.writes).toBe(0)

    rerender({ pieces: { ...PIECES, view: 'backtest' } })
    expect(storage.writes).toBe(0)

    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(storage.writes).toBe(0)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    // Un save = sesión + contenido del par (D1): dos claves.
    expect(storage.writes).toBe(2)
    expect(storedView(storage)).toBe('backtest')
  })

  it('cada save escribe la sesión y el contenido del par en sus claves (D1)', () => {
    vi.useFakeTimers()
    const storage = new CountingStorage()
    const indicators = {
      ...DEFAULT_INDICATOR_SETTINGS,
      sma: { enabled: true, period: 30 },
    }
    const { rerender } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    rerender({ pieces: { ...PIECES, indicators } })
    act(() => {
      vi.advanceTimersByTime(300)
    })

    expect(storedView(storage)).toBe('chart')
    expect(storedIndicators(storage)).toEqual(indicators)
    expect(storage.getItem(pairChartKey(BTC, 'binance'))).not.toBeNull()
  })

  it('el contenido vive en la clave de su par y proveedor (D1)', () => {
    vi.useFakeTimers()
    const storage = new CountingStorage()
    const { rerender } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    // Cambio de instrumento: la clave del contenido cambia con él.
    rerender({ pieces: { ...PIECES, instrument: ETH } })
    act(() => {
      vi.advanceTimersByTime(300)
    })

    expect(storage.getItem(pairChartKey(ETH, 'binance'))).not.toBeNull()
    expect(storage.getItem(pairChartKey(BTC, 'binance'))).toBeNull()
    // La sesión registra el par nuevo.
    expect(
      (JSON.parse(storage.getItem(CHART_UI_KEY) ?? '{}') as { instrument: string }).instrument,
    ).toBe('ETH/USDT')
  })

  it('varios cambios en la ventana de debounce producen una sola escritura', () => {
    vi.useFakeTimers()
    const storage = new CountingStorage()
    const { rerender } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    rerender({ pieces: { ...PIECES, view: 'backtest' } })
    rerender({ pieces: { ...PIECES, view: 'replay' } })
    rerender({ pieces: { ...PIECES, view: 'history' } })

    act(() => {
      vi.advanceTimersByTime(300)
    })

    expect(storage.writes).toBe(2)
    expect(storedView(storage)).toBe('history')
  })

  it('pagehide escribe lo pendiente de inmediato y no repite', () => {
    vi.useFakeTimers()
    const storage = new CountingStorage()
    const { rerender } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    rerender({ pieces: { ...PIECES, view: 'optimization' } })
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })

    expect(storage.writes).toBe(2)
    expect(storedView(storage)).toBe('optimization')

    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(storage.writes).toBe(2)
  })

  it('al desmontar se escribe lo que quedó pendiente', () => {
    vi.useFakeTimers()
    const storage = new CountingStorage()
    const { rerender, unmount } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    rerender({ pieces: { ...PIECES, view: 'history' } })
    unmount()

    expect(storage.writes).toBe(2)
    expect(storedView(storage)).toBe('history')
  })

  describe('flush (D6)', () => {
    it('escribe lo pendiente ya mismo, sin esperar al debounce', () => {
      vi.useFakeTimers()
      const storage = new CountingStorage()
      const { rerender, result } = renderHook(
        ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage, pieces }),
        { initialProps: { pieces: PIECES } },
      )

      rerender({ pieces: { ...PIECES, view: 'replay' } })
      expect(storage.writes).toBe(0) // aún dentro de la ventana

      act(() => {
        result.current.flush()
      })

      expect(storage.writes).toBe(2)
      expect(storedView(storage)).toBe('replay')

      // Lo ya escrito no se repite al llegar el debounce.
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(storage.writes).toBe(2)
    })

    it('sin cambios pendientes no escribe nada', () => {
      vi.useFakeTimers()
      const storage = new CountingStorage()
      const { result } = renderHook(() => useChartUiPersistence({ storage, pieces: PIECES }))

      act(() => {
        result.current.flush()
      })

      expect(storage.writes).toBe(0)
    })
  })

  it('sin storage no se escribe ni se rompe nada', () => {
    vi.useFakeTimers()
    const { rerender, unmount, result } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage: null, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    rerender({ pieces: { ...PIECES, view: 'backtest' } })
    act(() => {
      vi.advanceTimersByTime(300)
    })
    act(() => {
      expect(() => result.current.flush()).not.toThrow()
    })

    expect(() => unmount()).not.toThrow()
  })
})
