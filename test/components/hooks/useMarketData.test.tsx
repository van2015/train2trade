import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import { type MarketDataSource, useMarketData } from '@/components/hooks/useMarketData'
import type { StoredChartUi } from '@/components/utils/chartUiStorage'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/chartData'
import { DEFAULT_BOX_STYLE, nextBoxId, type ChartBox } from '@/components/utils/boxDrawing'
import { nextProfileId } from '@/components/utils/profileDrawing'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { CandleRepository } from '@/storage/candleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const NO_PROVIDER: MarketDataProvider = { getCandles: async () => [] }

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
function seed(repository: CandleRepository, timeframe: Timeframe, count: number): void {
  repository.save(
    BTC,
    timeframe,
    Array.from({ length: count }, (_, index) =>
      candle(1_700_000_000_000 + index * timeframe.ms, 100),
    ),
  )
}

describe('useMarketData', () => {
  it('el par y sus velas cambian juntos: ninguna fuente expuesta mezcla timeframe y serie', () => {
    const repository = new CandleRepository(new MemoryStorage())
    seed(repository, Timeframe.HOUR, 10)
    seed(repository, Timeframe.MINUTE, 10)

    const seen: MarketDataSource[] = []
    const { result } = renderHook(() => {
      const data = useMarketData({ repository, provider: NO_PROVIDER })
      seen.push(data.source)
      return data
    })

    act(() => {
      result.current.onTimeframeChange(Timeframe.MINUTE)
    })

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

  it('un almacenamiento de velas corrupto deja la serie vacía y avisa en el status', () => {
    const storage = new MemoryStorage()
    storage.setItem('candles:BTC/USDT:1h', '{no es json')
    const repository = new CandleRepository(storage)

    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    expect(result.current.candles).toEqual([])
    expect(result.current.status).toEqual({
      kind: 'error',
      text: 'Datos corruptos en "candles:BTC/USDT:1h": el JSON no es válido',
    })
  })

  it('sin estado persistido arranca con los defaults actuales', () => {
    const repository = new CandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: null }),
    )

    expect(result.current.instrument.toString()).toBe('BTC/USDT')
    expect(result.current.timeframe).toBe(Timeframe.HOUR)
    expect(result.current.settings).toEqual(DEFAULT_INDICATOR_SETTINGS)
    expect(result.current.profileSettings).toEqual(DEFAULT_VOLUME_PROFILE_SETTINGS)
    expect(result.current.boxes).toEqual([])
    expect(result.current.profiles).toEqual([])
    expect(result.current.boxStyle).toEqual(DEFAULT_BOX_STYLE)
  })

  it('con estado persistido restaura par, indicadores, cajas, perfiles y estilos', () => {
    const repository = new CandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: INITIAL }),
    )

    expect(result.current.instrument.toString()).toBe('ETH/USDT')
    expect(result.current.timeframe).toBe(Timeframe.from('15m'))
    expect(result.current.settings).toEqual(INITIAL.indicators)
    expect(result.current.profileSettings).toEqual(INITIAL.profileSettings)
    expect(result.current.boxStyle).toEqual(INITIAL.boxStyle)
    expect(result.current.boxes).toEqual(INITIAL.boxes)
    expect(result.current.profiles).toEqual(INITIAL.profiles)
  })

  it('las herramientas de dibujo no se restauran: son estado de sesión', () => {
    const repository = new CandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: INITIAL }),
    )

    expect(result.current.tool).toBeNull()
    expect(result.current.selectedBoxId).toBeNull()

    // Armar desde la toolbar y deseleccionar: una sola herramienta a la vez (D6).
    act(() => result.current.onToolChange('profile'))
    expect(result.current.tool).toBe('profile')
    expect(result.current.selectedBoxId).toBeNull()

    act(() => result.current.onToolChange(null))
    expect(result.current.tool).toBeNull()
  })

  it('adelanta las secuencias de ids para que no colisionen con las nuevas', () => {
    const repository = new CandleRepository(new MemoryStorage())

    renderHook(() => useMarketData({ repository, provider: NO_PROVIDER, initial: INITIAL }))

    expect(nextBoxId()).toBe('box8')
    expect(nextProfileId()).toBe('vp4')
  })

  it('solo hay un dibujo seleccionado a la vez (perfil y caja se excluyen)', () => {
    const repository = new CandleRepository(new MemoryStorage())
    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    act(() => result.current.onSelectedProfileChange('vp1'))
    expect(result.current.selectedProfileId).toBe('vp1')
    expect(result.current.selectedBoxId).toBeNull()

    act(() => result.current.onSelectedBoxChange('box1'))
    expect(result.current.selectedBoxId).toBe('box1')
    expect(result.current.selectedProfileId).toBeNull()
  })

  it('al borrar el perfil seleccionado queda deseleccionado', () => {
    const repository = new CandleRepository(new MemoryStorage())
    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    act(() => result.current.onSelectedProfileChange('vp1'))
    act(() => result.current.onProfilesChange([{ id: 'vp2', from: 1, to: 2 }]))

    expect(result.current.selectedProfileId).toBeNull()
  })

  it('un initial sin campos cae en defaults en lugar de romper', () => {
    const repository = new CandleRepository(new MemoryStorage())
    const partial = { v: 1 } as unknown as StoredChartUi

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: partial }),
    )

    expect(result.current.settings).toEqual(DEFAULT_INDICATOR_SETTINGS)
    expect(result.current.boxes).toEqual([])
    expect(result.current.profiles).toEqual([])
    expect(result.current.instrument.toString()).toBe('BTC/USDT')
    expect(result.current.timeframe).toBe(Timeframe.HOUR)
  })
})
