import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { App } from '@/components/pages/App'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { ExperimentRepository } from '@/storage/experimentRepository'
import { IndexedDbCandleRepository } from '@/storage/indexedDbCandleRepository'
import { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { StrategyRepository } from '@/storage/strategyRepository'
import { MemoryStorage } from '../../support/memoryStorage'
import { fakeProvider } from '../../support/provider'
import { chartEvents, seriesMock, timeScaleMock } from '../../support/lightweightChartsMock'

vi.mock('lightweight-charts', () => import('../../support/lightweightChartsMock'))

/**
 * Conteo de llamadas al provider en el escenario «los datos cargados terminan
 * antes de ahora» (100 velas por detrás del instante actual, o más). Hueco =
 * rango pedido − lo que hay en el repositorio; cada página ≤ `pageSize`
 * (1000) y hasta `MAX_PARALLEL_PAGES` (5) en paralelo (plan
 * `window-pagination-plan.md`, D1/D3/D8).
 */
const HOUR = Timeframe.HOUR.ms
const PAGE_SIZE = 1000 // tope de página que declara el proveedor falso
const ALIGNED_NOW = Math.floor(Date.now() / HOUR) * HOUR
const BTC = Instrument.of('BTC', 'USDT')

/** Los100 velas cargadas acabán `barsBehind` barras por detrás de ahora. */
function seedRange(barsBehind: number): { first: number; last: number } {
  const last = ALIGNED_NOW - barsBehind * HOUR
  return { first: last - 99 * HOUR, last }
}

function candle(time: number, close = 100): Candle {
  return Candle.from({ time, open: 90, high: 110, low: 80, close, volume: 42 })
}

/** Velas que devolvería el proveedor para un rango horario alineado. */
function candlesFor(range?: TimeRange): Candle[] {
  if (range?.from === undefined || range?.to === undefined) return []
  const from = range.from
  const total = Math.floor((range.to - from) / HOUR) + 1
  return Array.from({ length: total }, (_, index) => candle(from + index * HOUR, 100))
}

/** Contenido del par `BTC/USDT:binance` con los rangos dados (D1 del plan). */
function pairState(ranges: Record<string, TimeRange>) {
  return JSON.stringify({
    v: 1,
    indicators: DEFAULT_INDICATOR_SETTINGS,
    boxes: [],
    ranges,
  })
}

/** Handler del rango visible registrado por el chart (simula la librería). */
function rangeHandler(): (visible: { from: number; to: number } | null) => void {
  return timeScaleMock.subscribeVisibleTimeRangeChange.mock.calls[0]?.[0] as never
}

let repository: StorageCandleRepository
let experiments: ExperimentRepository
let strategies: StrategyRepository
let uiStorage: MemoryStorage
let getCandles: ReturnType<typeof vi.fn<MarketDataProvider['getCandles']>>

beforeEach(() => {
  vi.clearAllMocks()
  seriesMock.created.length = 0
  chartEvents.emitRangeOnFitContent = true
  timeScaleMock.coordinateToTime.mockImplementation((x) => x)
  repository = new StorageCandleRepository(new MemoryStorage())
  experiments = new ExperimentRepository(new MemoryStorage())
  strategies = new StrategyRepository(new MemoryStorage())
  uiStorage = new MemoryStorage()
  uiStorage.setItem('ui:candle-store', 'storage')
  getCandles = vi.fn<MarketDataProvider['getCandles']>(async (_i, _tf, range) => candlesFor(range))
})

async function seed(barsBehind: number) {
  const { first } = seedRange(barsBehind)
  await repository.save(
    BTC,
    Timeframe.HOUR,
    Array.from({ length: 100 }, (_, index) => candle(first + index * HOUR)),
  )
}

/** Monta la app (provider espiado) y espera a que las velas sembradas pinten. */
async function mountApp() {
  render(
    <App
      repositories={{
        storage: repository,
        indexeddb: new IndexedDbCandleRepository(new IDBFactory()),
      }}
      createProviders={() => ({
        binance: fakeProvider({ pageSize: PAGE_SIZE, getCandles }),
        bybit: fakeProvider({ id: 'bybit' }),
        bitget: fakeProvider({ id: 'bitget' }),
        simplefx: fakeProvider({ id: 'simplefx' }),
      })}
      catalogRepository={new InstrumentCatalogRepository(new IDBFactory())}
      experiments={experiments}
      strategies={strategies}
      uiStorage={uiStorage}
    />,
  )
  await waitFor(() => expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument())
}

/** Deja terminar fetches y effects en vuelo (dos vueltas de macrotareas). */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('llamadas al provider con datos por detrás del instante actual', () => {
  it('el rango visible sobre los datos cargados no pide nada', async () => {
    const { first, last } = seedRange(100)
    await seed(100)
    await mountApp()

    // El chart encaja su rango (fitContent) sobre los datos: hueco = nada.
    act(() => rangeHandler()?.({ from: first / 1000, to: last / 1000 }))
    await settle()

    expect(getCandles).not.toHaveBeenCalled()
  })

  it('un rango persistido que llega hasta ahora rellena el hueco en una sola página', async () => {
    const { first } = seedRange(100)
    await seed(100)
    uiStorage.setItem(
      'ui:pair-state:BTC/USDT:binance',
      pairState({ chart: { from: first, to: ALIGNED_NOW } }),
    )

    await mountApp()
    await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(1))
    await settle()

    // Hueco de100 velas (última cargada +1 → ahora) → una sola página.
    expect(getCandles).toHaveBeenCalledTimes(1)
    expect(getCandles.mock.calls[0]?.[2]?.to).toBe(ALIGNED_NOW)
  })

  it('solo la ventana activa rellena al montar: las ocultas no piden hasta abrirse', async () => {
    const { first } = seedRange(100)
    await seed(100)
    uiStorage.setItem(
      'ui:pair-state:BTC/USDT:binance',
      pairState({
        chart: { from: first, to: ALIGNED_NOW },
        replay: { from: first + 20 * HOUR, to: ALIGNED_NOW - 50 * HOUR },
        testforward: { from: first + 30 * HOUR, to: ALIGNED_NOW },
      }),
    )

    await mountApp()
    await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(1))
    await settle()

    // Solo la ventana activa (gráfica) rellena su rango persistido: la de
    // replay habría pedido un subconjunto con bordes distintos (otra llamada
    // con solape) y la de test-forward otra igual que la del gráfico.
    expect(getCandles).toHaveBeenCalledTimes(1)
    expect(getCandles.mock.calls[0]?.[2]?.to).toBe(ALIGNED_NOW)
  })

  it('al abrir la pestaña de replay su ventana rellena su rango', async () => {
    const { first } = seedRange(100)
    await seed(100)
    uiStorage.setItem(
      'ui:pair-state:BTC/USDT:binance',
      pairState({ replay: { from: first, to: ALIGNED_NOW } }),
    )

    await mountApp()
    expect(getCandles).not.toHaveBeenCalled() // activa = gráfica, sin rango → nada

    fireEvent.click(screen.getByRole('tab', { name: 'Replay' }))

    // La ventana se activa y pide su hueco (una sola página).
    await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(1))
    await settle()
    expect(getCandles).toHaveBeenCalledTimes(1)
    expect(getCandles.mock.calls[0]?.[2]?.to).toBe(ALIGNED_NOW)
  })

  it('el botón sin fechas rellena los dos huecos del rango reciente (antes y después de los datos)', async () => {
    await seed(100)
    await mountApp()
    expect(getCandles).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('descargadas'))
    await settle()

    // El rango reciente (últimas `pageSize` velas hasta ahora) abarca más allá
    // de los datos cargados: hueco por delante (antes de la primera vela) +
    // hueco por detrás (última vela → ahora) =2 páginas =2 llamadas.
    expect(getCandles).toHaveBeenCalledTimes(2)
  })

  it('un gesto hasta ahora rellena el hueco posterior en una página', async () => {
    const { first } = seedRange(100)
    await seed(100)
    await mountApp()

    act(() => rangeHandler()?.({ from: first / 1000, to: ALIGNED_NOW / 1000 }))
    await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(1))
    await settle()

    // Solo el hueco posterior cabe en una página (≤1000 velas).
    expect(getCandles).toHaveBeenCalledTimes(1)
  })

  it('un hueco grande en un rango histórico se pagina (≤1000 velas por página, hasta5 en paralelo)', async () => {
    await seed(5000)
    await mountApp()

    // Región vieja sin datos (no llega al presente): D3 — se pide entero.
    const to = ALIGNED_NOW - 6000 * HOUR
    act(() => rangeHandler()?.({ from: (to - 4999 * HOUR) / 1000, to: to / 1000 }))
    await waitFor(() => expect(getCandles.mock.calls.length).toBeGreaterThan(0))
    await settle()
    await settle()

    //5000 velas de hueco →5 páginas (el paralelo acotado no cambia el total).
    expect(getCandles).toHaveBeenCalledTimes(5)
    for (const [, , range] of getCandles.mock.calls) {
      const bars = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
      expect(bars).toBeLessThanOrEqual(1000)
    }
  })

  it('un hueco grande hasta hoy se acota a la última página (anchored-window-fetch, D1)', async () => {
    const { first } = seedRange(5000)
    await seed(5000)
    await mountApp()

    // Mismo gesto que antes —el rango llega hasta hoy—: ya no se puentea desde
    // la última vela (hace5000 horas) hasta la fecha actual, página a página.
    act(() => rangeHandler()?.({ from: first / 1000, to: ALIGNED_NOW / 1000 }))
    await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(1))
    await settle()

    // Solo la ventana desde hoy (≤ pageSize velas), en una sola llamada.
    expect(getCandles).toHaveBeenCalledTimes(1)
    const range = getCandles.mock.calls[0]?.[2]
    const bars = Math.floor(((range?.to ?? 0) - (range?.from ?? 0)) / HOUR) + 1
    expect(bars).toBeLessThanOrEqual(PAGE_SIZE)
    expect(range?.from).toBeGreaterThanOrEqual(ALIGNED_NOW - 999 * HOUR)
    expect(range?.to).toBe(ALIGNED_NOW)
  })
})
