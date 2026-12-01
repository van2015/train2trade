import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CHART_UI_KEY, type ChartUiPieces } from '@/components/utils/chartUiStorage'
import { useChartUiPersistence } from '@/components/hooks/useChartUiPersistence'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_BOX_STYLE } from '@/components/utils/boxDrawing'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { MemoryStorage } from '../../support/memoryStorage'

/** Almacén que cuenta las escrituras (el debounce se mide en llamadas). */
class CountingStorage extends MemoryStorage {
  writes = 0

  override setItem(key: string, value: string): void {
    this.writes += 1
    super.setItem(key, value)
  }
}

const PIECES: ChartUiPieces = {
  instrument: Instrument.of('BTC', 'USDT'),
  timeframe: Timeframe.HOUR,
  view: 'chart',
  indicators: DEFAULT_INDICATOR_SETTINGS,
  profiles: [],
  profileSettings: DEFAULT_VOLUME_PROFILE_SETTINGS,
  boxes: [],
  boxStyle: DEFAULT_BOX_STYLE,
  ranges: {},
}

function storedView(storage: MemoryStorage): unknown {
  const raw = storage.getItem(CHART_UI_KEY)
  return raw === null ? null : (JSON.parse(raw) as { view: string }).view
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
    expect(storage.writes).toBe(1)
    expect(storedView(storage)).toBe('backtest')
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

    expect(storage.writes).toBe(1)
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

    expect(storage.writes).toBe(1)
    expect(storedView(storage)).toBe('optimization')

    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(storage.writes).toBe(1)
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

    expect(storage.writes).toBe(1)
    expect(storedView(storage)).toBe('history')
  })

  it('sin storage no se escribe ni se rompe nada', () => {
    vi.useFakeTimers()
    const { rerender, unmount } = renderHook(
      ({ pieces }: { pieces: ChartUiPieces }) => useChartUiPersistence({ storage: null, pieces }),
      { initialProps: { pieces: PIECES } },
    )

    rerender({ pieces: { ...PIECES, view: 'backtest' } })
    act(() => {
      vi.advanceTimersByTime(300)
    })

    expect(() => unmount()).not.toThrow()
  })
})
