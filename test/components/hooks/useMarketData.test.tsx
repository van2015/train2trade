import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import {
  CATALOG_TTL_MS,
  type MarketDataSource,
  isCatalogFresh,
  useMarketData,
} from '@/components/hooks/useMarketData'
import type { PairChartUi, SessionChartUi } from '@/components/utils/chartUiStorage'
import { alertStateKey, buildAlertState } from '@/components/utils/alertState'
import { PriceAlert } from '@/domain/alerts/priceAlert'
import type { Candle } from '@/domain/candles/candle'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_BOX_STYLE, nextBoxId, type ChartBox } from '@/components/utils/boxDrawing'
import { nextProfileId } from '@/components/utils/profileDrawing'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'
import { fakeProvider } from '../../support/provider'

const BTC = Instrument.of('BTC', 'USDT')
const PAGE_SIZE = 1000 // tope de página que declara el proveedor falso
const NO_PROVIDER: MarketDataProvider = fakeProvider({ pageSize: PAGE_SIZE })

const FROM = 1_700_000_000_000
const box = (id: string): ChartBox => ({
  id,
  from: FROM,
  to: FROM + 3_600_000,
  top: 120,
  bottom: 90,
  style: DEFAULT_BOX_STYLE,
})

const SESSION: SessionChartUi = {
  v: 1,
  instrument: 'ETH/USDT',
  timeframe: '15m',
  view: 'chart',
  profiles: [{ id: 'vp3', from: FROM, to: FROM + 3_600_000, toExclusive: FROM + 7_200_000 }],
  profileSettings: { ...DEFAULT_VOLUME_PROFILE_SETTINGS, rows: 96, placement: 'right' },
  boxStyle: { ...DEFAULT_BOX_STYLE, fill: '#00ff00' },
}

const PAIR: PairChartUi = {
  v: 1,
  indicators: {
    sma: { enabled: false, period: 55 },
    ema: { enabled: true, period: 9 },
    rsi: { enabled: false, period: 14 },
    lowestLow: { enabled: true, period: 30 },
  },
  boxes: [box('box1'), box('box7')],
  ranges: {},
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
    storage.setItem('candles:binance:BTC/USDT:1h', '{no es json')
    const repository = new StorageCandleRepository(storage)

    const { result } = renderHook(() => useMarketData({ repository, provider: NO_PROVIDER }))

    await waitFor(() =>
      expect(result.current.status).toEqual({
        kind: 'error',
        text: 'Datos corruptos en "candles:binance:BTC/USDT:1h": el JSON no es válido',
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

  it('con estado persistido restaura la sesión y el contenido de su par', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({
        repository,
        provider: NO_PROVIDER,
        initial: SESSION,
        pairInitial: PAIR,
      }),
    )

    // Sesión (globales): par, pestaña, perfiles y estilo.
    expect(result.current.instrument.toString()).toBe('ETH/USDT')
    expect(result.current.timeframe).toBe(Timeframe.from('15m'))
    expect(result.current.drawings.profileSettings).toEqual(SESSION.profileSettings)
    expect(result.current.drawings.boxStyle).toEqual(SESSION.boxStyle)
    expect(result.current.drawings.profiles).toEqual(SESSION.profiles)
    // Contenido del par (D2): indicadores y cajas.
    expect(result.current.settings).toEqual(PAIR.indicators)
    expect(result.current.drawings.boxes).toEqual(PAIR.boxes)
  })

  it('las herramientas de dibujo no se restauran: son estado de sesión', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())

    const { result } = renderHook(() =>
      useMarketData({
        repository,
        provider: NO_PROVIDER,
        initial: SESSION,
        pairInitial: PAIR,
      }),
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

    renderHook(() =>
      useMarketData({
        repository,
        provider: NO_PROVIDER,
        initial: SESSION,
        pairInitial: PAIR,
      }),
    )

    expect(nextBoxId()).toBe('box8') // cajas del par inicial
    expect(nextProfileId()).toBe('vp4') // perfiles de la sesión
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
    act(() =>
      result.current.drawings.onProfilesChange([{ id: 'vp2', from: 1, to: 2, toExclusive: 3 }]),
    )

    expect(result.current.drawings.selectedProfileId).toBeNull()
  })

  it('un initial sin campos cae en defaults en lugar de romper', () => {
    const repository = new StorageCandleRepository(new MemoryStorage())
    const partial = { v: 1 } as unknown as SessionChartUi

    const { result } = renderHook(() =>
      useMarketData({ repository, provider: NO_PROVIDER, initial: partial }),
    )

    expect(result.current.settings).toEqual(DEFAULT_INDICATOR_SETTINGS)
    expect(result.current.drawings.boxes).toEqual([])
    expect(result.current.drawings.profiles).toEqual([])
    expect(result.current.instrument.toString()).toBe('BTC/USDT')
    expect(result.current.timeframe).toBe(Timeframe.HOUR)
  })

  describe('onPairChange (pair-chart-state D4/D5)', () => {
    /** Contenido «del par destino»: otro indicador y otra caja. */
    const DESTINY: PairChartUi = {
      v: 1,
      indicators: { ...DEFAULT_INDICATOR_SETTINGS, rsi: { enabled: true, period: 7 } },
      boxes: [box('box9')],
      ranges: { chart: { from: FROM, to: FROM + 3_600_000 } },
    }

    function renderWithPair() {
      const repository = new StorageCandleRepository(new MemoryStorage())
      return renderHook(() =>
        useMarketData({
          repository,
          provider: NO_PROVIDER,
          initial: SESSION,
          pairInitial: PAIR,
        }),
      )
    }

    it('sustituye indicadores y cajas por los del par destino', () => {
      const { result } = renderWithPair()
      expect(result.current.settings).toEqual(PAIR.indicators)

      act(() => result.current.onPairChange(DESTINY))

      expect(result.current.settings).toEqual(DESTINY.indicators)
      expect(result.current.drawings.boxes).toEqual(DESTINY.boxes)
    })

    it('con null vuelve a defaults sin tocar perfiles ni estilo (D2)', () => {
      const { result } = renderWithPair()

      act(() => result.current.onPairChange(null))

      expect(result.current.settings).toEqual(DEFAULT_INDICATOR_SETTINGS)
      expect(result.current.drawings.boxes).toEqual([])
      // Globales: intactos.
      expect(result.current.drawings.profiles).toEqual(SESSION.profiles)
      expect(result.current.drawings.boxStyle).toEqual(SESSION.boxStyle)
      expect(result.current.instrument.toString()).toBe('ETH/USDT')
    })

    it('re-adelanta el contador de cajas al contenido del destino', () => {
      const { result } = renderWithPair()

      // Ids altas para que el avance sea observable con independencia de la
      // secuencia global (compartida entre tests).
      act(() => result.current.onPairChange({ ...DESTINY, boxes: [box('box99')] }))

      expect(nextBoxId()).toBe('box100')
    })

    it('deselecciona la caja si el destino no la contiene', () => {
      const { result } = renderWithPair()
      act(() => result.current.drawings.onSelectedBoxChange('box1'))
      expect(result.current.drawings.selectedBoxId).toBe('box1')

      act(() => result.current.onPairChange(DESTINY)) // sin box1

      expect(result.current.drawings.selectedBoxId).toBeNull()
    })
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
        useMarketData({ repository, provider: fakeProvider({ pageSize: PAGE_SIZE, getCandles }) }),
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
        useMarketData({ repository, provider: fakeProvider({ pageSize: PAGE_SIZE, getCandles }) }),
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
        useMarketData({ repository, provider: fakeProvider({ pageSize: PAGE_SIZE, getCandles }) }),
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
        useMarketData({ repository, provider: fakeProvider({ pageSize: PAGE_SIZE, getCandles }) }),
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

  describe('catálogo de activos (T6, multi-provider-plan §3.2)', () => {
    const ADA = Instrument.of('ADA', 'USDT')

    function catalogSetup() {
      const catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
      const listInstruments = vi.fn<MarketDataProvider['listInstruments']>(async () => [BTC, ADA])
      const provider = fakeProvider({ listInstruments })
      const repository = new StorageCandleRepository(new MemoryStorage())
      return { catalogRepository, listInstruments, provider, repository }
    }

    it('isCatalogFresh usa el TTL de 24 h', () => {
      const now = 1_700_000_000_000
      expect(CATALOG_TTL_MS).toBe(24 * 60 * 60 * 1000)
      expect(isCatalogFresh(now - 23 * 3_600_000, now)).toBe(true)
      expect(isCatalogFresh(now - 25 * 3_600_000, now)).toBe(false)
      expect(isCatalogFresh(now, now)).toBe(true)
    })

    it('sin datos persistidos pide el catálogo una vez y lo guarda (leer primero)', async () => {
      const { catalogRepository, listInstruments, provider, repository } = catalogSetup()

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, catalogRepository }),
      )

      await waitFor(() => expect(result.current.catalog).toHaveLength(2))
      expect(listInstruments).toHaveBeenCalledTimes(1)
      expect(await catalogRepository.get('binance')).toMatchObject({
        instruments: ['BTC/USDT', 'ADA/USDT'],
      })
      expect(result.current.catalog.map(String)).toEqual(['BTC/USDT', 'ADA/USDT'])
    })

    it('con el catálogo fresco no hace ninguna llamada (solo lee el repo)', async () => {
      const { catalogRepository, listInstruments, provider, repository } = catalogSetup()
      await catalogRepository.save('binance', [BTC], Date.now())

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, catalogRepository }),
      )

      await waitFor(() => expect(result.current.catalog).toHaveLength(1))
      expect(listInstruments).not.toHaveBeenCalled()
      expect(result.current.catalog.map(String)).toEqual(['BTC/USDT'])
    })

    it('caducado: sirve lo persistido al instante y refresca en segundo plano', async () => {
      const { catalogRepository, provider, repository } = catalogSetup()
      await catalogRepository.save('binance', [BTC], Date.now() - CATALOG_TTL_MS - 1)
      // El refresh queda abierto: sin él, el mock resuelve antes de poder
      // observar el estado stale que se sirve primero.
      let releaseRefresh: (instruments: readonly Instrument[]) => void = () => undefined
      const gated = vi.fn(
        () =>
          new Promise<readonly Instrument[]>((resolve) => {
            releaseRefresh = resolve
          }),
      )
      provider.listInstruments = gated

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, catalogRepository }),
      )

      // Lo caducado se sirve ya (stale)…
      await waitFor(() => expect(result.current.catalog.map(String)).toEqual(['BTC/USDT']))
      // …y el refresh en background lo sustituye y lo guarda.
      await act(async () => {
        releaseRefresh([BTC, ADA])
      })
      await waitFor(() =>
        expect(result.current.catalog.map(String)).toEqual(['BTC/USDT', 'ADA/USDT']),
      )
      expect(gated).toHaveBeenCalledTimes(1)
      await waitFor(async () => {
        const stored = await catalogRepository.get('binance')
        expect(stored?.fetchedAt).toBeGreaterThan(Date.now() - 1000)
      })
    })

    it('si el refresh falla se conserva lo servido (D11)', async () => {
      const { catalogRepository, provider, repository } = catalogSetup()
      await catalogRepository.save('binance', [BTC], Date.now() - CATALOG_TTL_MS - 1)
      const failing = vi.fn<MarketDataProvider['listInstruments']>(async () => {
        throw new Error('red caída')
      })
      const stale = fakeProvider({ listInstruments: failing })

      const { result } = renderHook(() =>
        useMarketData({ repository, provider: stale, catalogRepository }),
      )

      await waitFor(() => expect(failing).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(result.current.catalog.map(String)).toEqual(['BTC/USDT']))
      expect(result.current.status).toBeNull() // sin status: degradar en silencio
      expect(provider.listInstruments).not.toHaveBeenCalled()
    })

    it('si el repo está corrupto se intenta el fetch y un fallo deja catálogo vacío', async () => {
      const { catalogRepository, provider, repository } = catalogSetup()
      vi.spyOn(catalogRepository, 'get').mockRejectedValueOnce(new Error('corrupto'))
      const failing = vi.fn<MarketDataProvider['listInstruments']>(async () => {
        throw new Error('red caída')
      })
      const broken = fakeProvider({ listInstruments: failing })

      const { result } = renderHook(() =>
        useMarketData({ repository, provider: broken, catalogRepository }),
      )

      await waitFor(() => expect(failing).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(result.current.catalog).toEqual([]))
      expect(result.current.status).toBeNull()
      expect(provider.listInstruments).not.toHaveBeenCalled()
    })

    it('cambiar de proveedor relee el catálogo del nuevo y no mezcla', async () => {
      const catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
      const binanceList = vi.fn<MarketDataProvider['listInstruments']>(async () => [BTC])
      const bybitList = vi.fn<MarketDataProvider['listInstruments']>(async () => [ADA])
      const repository = new StorageCandleRepository(new MemoryStorage())
      const initialProps: { provider: MarketDataProvider } = {
        provider: fakeProvider({ listInstruments: binanceList }),
      }

      const { result, rerender } = renderHook(
        ({ provider }: { provider: MarketDataProvider }) =>
          useMarketData({ repository, provider, catalogRepository }),
        { initialProps },
      )

      await waitFor(() => expect(result.current.catalog.map(String)).toEqual(['BTC/USDT']))

      rerender({ provider: fakeProvider({ id: 'bybit', listInstruments: bybitList }) })

      // Nunca se expone el catálogo de otro proveedor (empieza vacío) y acaba
      // con el del nuevo.
      await waitFor(() => expect(result.current.catalog.map(String)).toEqual(['ADA/USDT']))
      expect(binanceList).toHaveBeenCalledTimes(1)
      expect(bybitList).toHaveBeenCalledTimes(1)
      expect(await catalogRepository.get('bybit')).toMatchObject({ instruments: ['ADA/USDT'] })
    })

    it('las sugerencias del hook son catálogo ∪ almacenados', async () => {
      const { catalogRepository, provider, repository } = catalogSetup()
      const doge = Instrument.of('DOGE', 'USDT')
      await repository.save(doge, Timeframe.HOUR, [candle(FROM, 100)])

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, catalogRepository }),
      )

      await waitFor(() => expect(result.current.catalog).toHaveLength(2))
      expect(result.current.instruments.map(String)).toEqual(['DOGE/USDT'])
      expect(result.current.catalog.map(String)).toEqual(['BTC/USDT', 'ADA/USDT'])
    })
  })

  // Plan `alerts-background-plan.md`: D1 (el feed vive con alertas activas)
  // y D2 (el mensaje del stream llega al evaluador).
  describe('feed en vivo con alertas (D1/D2)', () => {
    /** Proveedor fake cuyo `streamCandles` registra suscripciones. */
    function streamProvider() {
      const subscriptions: { onUpdate: (candle: Candle) => void; cancelled: boolean }[] = []
      const provider = fakeProvider({
        streamCandles: (_instrument, _timeframe, onUpdate) => {
          const subscription = { onUpdate, cancelled: false }
          subscriptions.push(subscription)
          return () => {
            subscription.cancelled = true
          }
        },
      })
      return { provider, subscriptions }
    }

    /** Almacén de alertas con una alerta activa en 110 (serie base en 100). */
    function storageWithAlert(): MemoryStorage {
      const storage = new MemoryStorage()
      storage.setItem(
        alertStateKey(BTC, 'binance'),
        JSON.stringify(buildAlertState([PriceAlert.of(110, 'alert1', FROM)])),
      )
      return storage
    }

    it('con una alerta activa el feed se suscribe aunque liveEnabled sea false (D1)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      await seed(repository, Timeframe.HOUR, 10)
      const { provider, subscriptions } = streamProvider()
      const alertStorage = storageWithAlert()

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, alertStorage, liveEnabled: false }),
      )

      await waitFor(() => expect(subscriptions).toHaveLength(1))
      expect(result.current.alerts.map((alert) => alert.status)).toEqual(['active'])
    })

    it('sin alertas el feed no se suscribe con liveEnabled false (comportamiento intacto)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      await seed(repository, Timeframe.HOUR, 10)
      const { provider, subscriptions } = streamProvider()
      const alertStorage = new MemoryStorage()

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, alertStorage, liveEnabled: false }),
      )

      await waitFor(() => expect(result.current.candles).toHaveLength(10))
      expect(subscriptions).toHaveLength(0)
    })

    it('al quitar la única alerta se cancela la suscripción (D1)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      await seed(repository, Timeframe.HOUR, 10)
      const { provider, subscriptions } = streamProvider()
      const alertStorage = storageWithAlert()

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, alertStorage, liveEnabled: false }),
      )
      await waitFor(() => expect(subscriptions).toHaveLength(1))

      act(() => result.current.onAlertRemove('alert1'))

      await waitFor(() => expect(subscriptions[0]?.cancelled).toBe(true))
    })

    it('un mensaje del stream dispara la alerta sin pasar por la serie (D2)', async () => {
      const repository = new StorageCandleRepository(new MemoryStorage())
      await seed(repository, Timeframe.HOUR, 10)
      const { provider, subscriptions } = streamProvider()
      const alertStorage = storageWithAlert()

      const { result } = renderHook(() =>
        useMarketData({ repository, provider, alertStorage, liveEnabled: false }),
      )
      await waitFor(() => expect(result.current.candles).toHaveLength(10))
      await waitFor(() => expect(subscriptions).toHaveLength(1))

      // La serie fijó el baseline en 100; el tick cruza 110 por el stream.
      act(() => subscriptions[0]?.onUpdate(candle(FROM + Timeframe.HOUR.ms, 120)))

      expect(result.current.alerts[0]?.status).toBe('triggered')
    })
  })
})
