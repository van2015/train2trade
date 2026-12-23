import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App } from '@/components/pages/App'
import { BinanceProvider } from '@/api/binance/binanceProvider'
import { BybitProvider } from '@/api/bybit/bybitProvider'
import { SimpleFXProvider } from '@/api/simplefx/simplefxProvider'
import type { FetchLike } from '@/api/http'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import type { CandleRepository } from '@/storage/candleRepository'
import { IndexedDbCandleRepository } from '@/storage/indexedDbCandleRepository'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'
import { ExperimentRepository } from '@/storage/experimentRepository'
import { StrategyRepository } from '@/storage/strategyRepository'
import type { StrategySpec } from '@/domain/strategies/spec'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { DEFAULT_BOX_STYLE } from '@/components/utils/boxDrawing'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
import { jsonResponse, kline } from '../../support/api'
import { fakeProvider } from '../../support/provider'
import { fakeWebSocketFactory } from '../../support/webSocket'
import { MemoryStorage } from '../../support/memoryStorage'
import { smaCrossSpec } from '../../support/specs'
import { IDBFactory } from 'fake-indexeddb'
import {
  chartEvents,
  chartMock,
  seriesMock,
  timeScaleMock,
} from '../../support/lightweightChartsMock'

vi.mock('lightweight-charts', () => import('../../support/lightweightChartsMock'))

function candle(time: number, close = 100): Candle {
  return Candle.from({ time, open: 90, high: 110, low: 80, close, volume: 42 })
}

let repository: StorageCandleRepository
let catalogRepository: InstrumentCatalogRepository
let experiments: ExperimentRepository
let strategies: StrategyRepository
let strategiesStorage: MemoryStorage
let uiStorage: MemoryStorage

/** Estrategia sma-cross(2/3): la misma que los E2E (cruces en i4/i7). */
const SPEC: StrategySpec = smaCrossSpec()

/** Segunda estrategia para el selector único (§1.9). */
const ALPHA_SPEC: StrategySpec = {
  name: 'alpha',
  version: 1,
  indicators: [{ alias: 'fast', kind: 'sma', period: 5 }],
  entry: {
    rule: { kind: 'condition', op: '>', a: 'close', b: 'fast' },
    execution: 'market',
  },
  exitRule: { kind: 'condition', op: '<', a: 'close', b: 'fast' },
}

/** Guarda la serie de cruce E2E (9 velas: sube en i4 y baja en i7) en el repositorio. */
async function seedCandles(closes: number[] = [100, 100, 100, 90, 130, 130, 130, 100, 100]) {
  await repository.save(
    Instrument.of('BTC', 'USDT'),
    Timeframe.HOUR,
    closes.map((close, index) => candle(1_700_000_000_000 + index * 3_600_000, close)),
  )
}

/** `fetch` que devuelve las klines del tramo que pide la URL (startTime/endTime/limit). */
async function rangeAwareFetch(url: string): Promise<Response> {
  const params = new URL(url).searchParams
  const from = Number(params.get('startTime'))
  const to = Number(params.get('endTime'))
  const limit = Number(params.get('limit'))
  const total = Math.min(limit, Math.floor((to - from) / Timeframe.HOUR.ms) + 1)
  return jsonResponse(
    Array.from({ length: total }, (_, index) => kline(from + index * Timeframe.HOUR.ms)),
  )
}

function renderApp(
  provider?: MarketDataProvider,
  indexeddb: CandleRepository = new IndexedDbCandleRepository(new IDBFactory()),
) {
  const fetchImpl = vi.fn<(url: string) => Promise<Response>>(async () =>
    jsonResponse([kline(1_700_000_000_000)]),
  )
  const marketProvider =
    provider ?? new BinanceProvider({ fetch: fetchImpl as unknown as FetchLike })
  const utils = render(
    <App
      createProviders={() => ({
        binance: marketProvider,
        bybit: fakeProvider({ id: 'bybit' }),
        bitget: fakeProvider({ id: 'bitget' }),
        simplefx: fakeProvider({ id: 'simplefx' }),
      })}
      repositories={{
        storage: repository,
        indexeddb,
      }}
      catalogRepository={catalogRepository}
      experiments={experiments}
      strategies={strategies}
      uiStorage={uiStorage}
    />,
  )
  return { fetchImpl, unmount: utils.unmount }
}

/** Panel de backtest (hay dos formularios con los mismos labels en la pantalla). */
function backtestPanel() {
  return within(screen.getByRole('region', { name: 'Backtest' }))
}

/** Abre una sección del acordeón del sidebar (por defecto solo "Datos" está abierta). */
function openSection(name: 'Datos' | 'Experimentos') {
  const header = screen.getByRole('button', { name })
  if (header.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(header)
  }
}

/** Clic real sobre el contenedor del chart (el dibujo escucha eventos nativos). */
function clickChart(x: number) {
  const container = document.querySelector('.candle-chart__canvas')
  expect(container).not.toBeNull()
  fireEvent.pointerDown(container as Element, { clientX: x, clientY: 100 })
  fireEvent.click(container as Element, { clientX: x, clientY: 100 })
}

/**
 * Espera a que el chart pinte la serie sembrada: la lectura del repositorio es
 * asíncrona y las interacciones siguientes (descargas, dibujos, paneles)
 * dependen de tener datos cargados.
 */
async function waitForChartData() {
  await waitFor(() => expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument())
}

/** Abre la sección «Alertas» del sidebar (no viene abierta por defecto). */
function openAlerts() {
  fireEvent.click(screen.getByRole('button', { name: 'Alertas' }))
}

/** Clic derecho en el chart y elige la opción del menú contextual. */
function addAlertFromChart() {
  fireEvent.contextMenu(document.querySelector('.candle-chart__canvas')!, {
    clientX: 5,
    clientY: 100,
  })
  fireEvent.click(screen.getByRole('menuitem', { name: /Añadir alerta/ }))
}

beforeEach(async () => {
  vi.clearAllMocks()
  seriesMock.created.length = 0
  chartEvents.emitRangeOnFitContent = false
  // El eje de tiempo del mock devuelve las coordenadas en segundos (identidad).
  timeScaleMock.coordinateToTime.mockImplementation((x) => x)
  repository = new StorageCandleRepository(new MemoryStorage())
  // Catálogo fresco y vacío: el montaje no pide `exchangeInfo` (que contaría
  // en los `fetchImpl` de los tests de velas) — el flujo de red del catálogo
  // se cubre en los tests T6/T8 con su propio repositorio.
  catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
  await catalogRepository.save('binance', [], Date.now())
  experiments = new ExperimentRepository(new MemoryStorage())
  strategiesStorage = new MemoryStorage()
  strategies = new StrategyRepository(strategiesStorage)
  strategies.save(SPEC)
  uiStorage = new MemoryStorage()
  // Los tests siembran en el proveedor Local: la elección (por defecto
  // IndexedDB) se fija aquí para que las velas sembradas sean visibles.
  uiStorage.setItem('ui:candle-store', 'storage')
})

describe('App', () => {
  it('muestra el estado vacío cuando no hay datos guardados', () => {
    renderApp()

    expect(screen.getByTestId('chart-empty')).toHaveTextContent('Sin datos para mostrar')
    expect(screen.queryByTestId('status')).not.toBeInTheDocument()
    expect(screen.getByTestId('chart-instrument')).toHaveTextContent('BTC/USDT · 1h')
    expect(screen.getByText('sin datos')).toBeInTheDocument()
  })

  it('agrupa los formularios en tres secciones colapsables del sidebar', () => {
    renderApp()

    const datos = screen.getByRole('button', { name: 'Datos' })
    const experimentos = screen.getByRole('button', { name: 'Experimentos' })
    const estrategias = screen.getByRole('button', { name: 'Estrategias' })

    // Por defecto solo "Datos" está abierta; no existe sección "Resultados"
    // (Historial es una pestaña desde la Fase 3).
    expect(datos).toHaveAttribute('aria-expanded', 'true')
    expect(experimentos).toHaveAttribute('aria-expanded', 'false')
    expect(estrategias).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Resultados' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ejecutar backtest' })).not.toBeInTheDocument()

    // Acordeón: abrir otra sección cierra la anterior.
    fireEvent.click(experimentos)
    expect(datos).toHaveAttribute('aria-expanded', 'false')
    expect(experimentos).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Ejecutar backtest' })).toBeInTheDocument()

    // La tercera sección (CRUD de estrategias, §1.8) abre el editor/lista.
    fireEvent.click(estrategias)
    expect(experimentos).toHaveAttribute('aria-expanded', 'false')
    expect(estrategias).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Nueva estrategia' })).toBeInTheDocument()

    // Y la sección abierta se puede cerrar del todo.
    fireEvent.click(estrategias)
    expect(estrategias).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Nueva estrategia' })).not.toBeInTheDocument()
  })

  it('permite alternar entre las seis pestañas del área principal', () => {
    renderApp()

    expect(screen.getByRole('tab', { name: 'Gráfico' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()

    // Backtest: estado vacío; el gráfico deja de estar montado.
    fireEvent.click(screen.getByRole('tab', { name: 'Backtest' }))
    expect(screen.getByRole('tab', { name: 'Backtest' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('backtest-results-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument()

    // Replay: controles + gráfico juntos en la misma pestaña.
    fireEvent.click(screen.getByRole('tab', { name: 'Replay' }))
    expect(screen.getByRole('region', { name: 'Replay' })).toBeVisible()
    expect(screen.getByTestId('replay-empty')).toBeVisible()
    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()

    // Test-Forward y Optimización: estado vacío (sin sesión / sin resultados).
    fireEvent.click(screen.getByRole('tab', { name: 'Test-Forward' }))
    expect(screen.getByTestId('tf-session-empty')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Optimización' }))
    expect(screen.getByTestId('opt-results-empty')).toBeInTheDocument()

    // Historial: el panel completo (siempre montado; visible al activar la pestaña).
    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }))
    expect(screen.getByTestId('history-empty')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Borrar todo' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Gráfico' }))
    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('backtest-results-empty')).not.toBeInTheDocument()
  })

  it('persiste la sección abierta del sidebar en el storage de UI', () => {
    const first = renderApp()
    fireEvent.click(screen.getByRole('button', { name: 'Experimentos' }))
    expect(screen.getByRole('button', { name: 'Experimentos' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    first.unmount()
    renderApp()

    expect(screen.getByRole('button', { name: 'Experimentos' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it('colapsa el sidebar a una tira, oculta su contenido y lo recuerda', () => {
    const first = renderApp()
    const toggle = screen.getByTestId('sidebar-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-label', 'Colapsar panel lateral')
    expect(screen.getByRole('button', { name: 'Datos' })).toBeInTheDocument()

    fireEvent.click(toggle)

    // El contenido se oculta sin desmontar (display:none): solo sale del árbol
    // de accesibilidad, y la elección se persiste.
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Datos' })).not.toBeInTheDocument()
    expect(screen.getByTestId('sidebar-toggle')).toBeInTheDocument()
    expect(uiStorage.getItem('ui:sidebar-collapsed')).toBe('1')

    first.unmount()
    renderApp()

    expect(screen.queryByRole('button', { name: 'Datos' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('sidebar-toggle'))

    expect(screen.getByRole('button', { name: 'Datos' })).toBeInTheDocument()
    expect(uiStorage.getItem('ui:sidebar-collapsed')).toBe('0')
  })

  it('restaura indicadores del par e instrumento y pestaña tras recargar', () => {
    const first = renderApp()

    // Cambiar primero a ETH: los indicadores son del par (D2), así que el
    // RSI se activa ya sobre la entrada de ETH/USDT:binance.
    fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /RSI/ }))
    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }))

    first.unmount()
    renderApp()

    expect(screen.getByRole('checkbox', { name: /RSI/ })).toBeChecked()
    expect(screen.getByTestId('chart-instrument')).toHaveTextContent('ETH/USDT · 1h')
    expect(screen.getByRole('tab', { name: 'Historial' })).toHaveAttribute('aria-selected', 'true')
  })

  it('un estado persistido inválido no impide arrancar (vuelve a los defaults)', () => {
    uiStorage.setItem('ui:chart-state', '{no es json')

    renderApp()

    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /RSI/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /SMA/ })).toBeChecked()
    expect(screen.getByRole('tab', { name: 'Gráfico' })).toHaveAttribute('aria-selected', 'true')
  })

  it('incluye el panel de backtest (deshabilitado sin datos)', () => {
    renderApp()
    openSection('Experimentos')

    expect(backtestPanel().getByLabelText('Capital inicial')).toHaveValue(1_000)
    expect(screen.getByRole('button', { name: 'Ejecutar backtest' })).toBeDisabled()
  })

  it('un único selector de estrategia comparte la selección con todos los paneles (§1.9)', () => {
    strategies.save(ALPHA_SPEC)
    const smaId = strategies.save(SPEC)
    renderApp()
    openSection('Experimentos')

    const select = screen.getByRole('combobox', { name: 'Estrategia' })
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'alpha@1', // orden name ascendente → la primera es la selección inicial
      'sma-cross@1',
    ])
    const tf = within(screen.getByRole('region', { name: 'Test-Forward' }))
    expect(backtestPanel().getByTestId('backtest-strategy-hint')).toHaveTextContent('alpha@1')
    expect(tf.getByTestId('tf-strategy-hint')).toHaveTextContent('alpha@1')

    fireEvent.change(select, { target: { value: smaId } })
    expect(backtestPanel().getByTestId('backtest-strategy-hint')).toHaveTextContent('sma-cross@1')
    expect(tf.getByTestId('tf-strategy-hint')).toHaveTextContent('sma-cross@1')
    expect(screen.queryByTestId('opt-no-params')).not.toBeInTheDocument()
  })

  it('incluye la pestaña Replay (controles sin datos) y el subtítulo de la fase', () => {
    renderApp()
    fireEvent.click(screen.getByRole('tab', { name: 'Replay' }))

    expect(screen.getByRole('region', { name: 'Replay' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeDisabled()
    expect(screen.getByTestId('replay-empty')).toHaveTextContent('descarga o importa')
    expect(screen.getByText(/Fase 6/)).toBeInTheDocument()
  })

  it('incluye los paneles de la Fase 6 (historial, test-forward y optimización)', () => {
    renderApp()
    openSection('Experimentos')

    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ejecutar optimización' })).toBeDisabled()

    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }))

    expect(screen.getByTestId('history-empty')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Borrar todo' })).toBeDisabled()
  })

  it('ejecutar un backtest lo auto-guarda en el historial', async () => {
    await seedCandles()
    renderApp()
    await waitForChartData()
    openSection('Experimentos')

    expect(screen.queryByTestId('history-table')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ejecutar backtest' }))

    const history = screen.getByTestId('history-table')
    expect(history).toHaveTextContent('sma-cross@1')
    expect(history).toHaveTextContent('BTC/USDT')
    expect(history).toHaveTextContent('1h')
    expect(experiments.list()).toHaveLength(1)
  })

  it('ejecuta un backtest desde la UI con las velas del repositorio', async () => {
    // Serie con cruce SMA(2)/SMA(3): sube en i4 y baja en i7 (igual que los E2E).
    await seedCandles()

    renderApp()
    await waitForChartData()
    openSection('Experimentos')
    fireEvent.click(screen.getByRole('button', { name: 'Ejecutar backtest' }))

    // Auto-conmutación (plan UI): los resultados abren su pestaña en el área principal.
    expect(screen.getByRole('tab', { name: 'Backtest' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('backtest-summary')).toHaveTextContent('sma-cross@1')
    expect(screen.getByTestId('backtest-metrics')).toHaveTextContent('Beneficio neto')
    expect(screen.getByTestId('backtest-trades')).toBeInTheDocument()
  })

  it('iniciar un test-forward corta el gráfico y abre su pestaña (§2.3)', async () => {
    await seedCandles()
    renderApp()
    await waitForChartData()
    openSection('Experimentos')

    // Hay dos formularios con los mismos labels: acotar al panel Test-Forward.
    const tf = within(screen.getByRole('region', { name: 'Test-Forward' }))
    fireEvent.click(tf.getByRole('button', { name: 'Iniciar sesión' }))

    // Auto-conmutación a la pestaña con la sesión viva y el gráfico cortado.
    expect(screen.getByRole('tab', { name: 'Test-Forward' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByTestId('tf-progress')).toHaveTextContent('5 / 9 velas')
    expect(screen.getByTestId('tf-decision')).toHaveTextContent('Entrada')
    expect(screen.getByText('5/9 velas')).toBeInTheDocument() // rango del gráfico (anti look-ahead)

    // La sesión NO genera ExperimentSnapshot (riesgo §: decisiones humanas + RNG).
    expect(experiments.list()).toHaveLength(0)
  })

  it('ejecutar una optimización muestra sus resultados en su pestaña', async () => {
    await seedCandles()
    renderApp()
    await waitForChartData()
    openSection('Experimentos')

    // Rejilla por defecto centrada en la spec (6 × 7 = 42 combinaciones) sobre las 9 velas.
    fireEvent.click(screen.getByRole('button', { name: 'Ejecutar optimización' }))

    expect(screen.getByRole('tab', { name: 'Optimización' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByTestId('opt-runs')).toBeInTheDocument()
  })

  it('recorta el gráfico a las velas consumidas durante el replay', async () => {
    await seedCandles()
    renderApp()
    await waitForChartData()
    fireEvent.click(screen.getByRole('tab', { name: 'Replay' }))

    expect(screen.getByText('9 velas')).toBeInTheDocument()
    expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument()

    // Sesión iniciada: cursor 0 → el gráfico (y sus líneas) no ven nada aún.
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }))
    expect(screen.getByText('0/9 velas')).toBeInTheDocument()
    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()

    // Un paso → exactamente una vela visible (sin look-ahead en la UI).
    fireEvent.click(screen.getByRole('button', { name: 'Paso' }))
    expect(screen.getByText('1/9 velas')).toBeInTheDocument()
    expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument()
    expect(screen.queryByText('9 velas')).not.toBeInTheDocument()
  })

  it('carga las velas existentes del repositorio al montar', async () => {
    await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [
      candle(1_700_000_000_000, 42_000),
      candle(1_700_003_600_000, 43_000),
    ])

    renderApp()

    await waitFor(() => expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument())
    expect(screen.getByText('2 velas')).toBeInTheDocument()
    expect(screen.getByTestId('chart-legend')).toHaveTextContent('43,000')
  })

  it('recarga las velas al cambiar de timeframe', async () => {
    await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [candle(1_700_000_000_000)])
    await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.DAY, [
      candle(1_700_000_000_000, 777),
      candle(1_700_086_400_000, 888),
      candle(1_700_172_800_000, 999),
    ])
    renderApp()

    await waitFor(() => expect(screen.getByText('1 velas')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '1d' } })

    await waitFor(() => expect(screen.getByText('3 velas')).toBeInTheDocument())
  })

  it('recarga las velas al cambiar de instrumento', async () => {
    await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [candle(1_700_000_000_000)])
    await repository.save(Instrument.of('ETH', 'USDT'), Timeframe.HOUR, [
      candle(1_700_000_000_000, 2_000),
      candle(1_700_003_600_000, 2_100),
    ])
    renderApp()

    fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })

    await waitFor(() => expect(screen.getByText('2 velas')).toBeInTheDocument())
    expect(screen.getByTestId('chart-instrument')).toHaveTextContent('ETH/USDT · 1h')
  })

  it('descarga velas del exchange, las guarda y las muestra', async () => {
    const { fetchImpl } = renderApp()

    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    // D5 (revisado): sin fechas → las últimas `pageSize` velas, una sola
    // página. El fake devuelve siempre la misma kline y el repositorio la
    // deduplica: 1 velas descargadas, 1 vela guardada.
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('1 velas descargadas'),
    )
    expect(screen.getByText('1 velas')).toBeInTheDocument()
    expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument()

    // Quedan guardadas: un nuevo montaje las ve sin volver a descargar.
    expect(await repository.count(Instrument.of('BTC', 'USDT'), Timeframe.HOUR)).toBe(1)
  })

  it('descarga con el rango de fechas indicado', async () => {
    const { fetchImpl } = renderApp()

    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2024-01-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2024-01-31' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1)) // 744 velas → 1 página
    const url = new URL(String(fetchImpl.mock.calls[0]?.[0]))
    expect(url.searchParams.get('startTime')).toBe('1704067200000')
    // D1: la página va alineada a velas (a 1h, la última del tramo es las 23:00
    // del 31; el 23:59:59.999 del rango pedido no es una vela) — misma cobertura.
    expect(url.searchParams.get('endTime')).toBe('1706742000000')
  })

  it('re-descarga el rango visible con su botón (force-refetch)', async () => {
    // El chart emite su rango visible al hacer fitContent con las velas: sin
    // eso la ventana no tiene rango decidido y `refresh` no tendría qué pedir.
    chartEvents.emitRangeOnFitContent = true
    const { fetchImpl } = renderApp()

    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('descargadas'))

    const before = fetchImpl.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Re-descargar rango visible' }))

    await waitFor(() => expect(fetchImpl.mock.calls.length).toBeGreaterThan(before))
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('re-descargadas'))
  })

  it('muestra el error del exchange sin romper la pantalla', async () => {
    const failing: MarketDataProvider = fakeProvider({
      getCandles: vi.fn(async () => {
        throw new Error('El exchange respondió 400: Invalid symbol.')
      }),
    })
    renderApp(failing)

    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('400'))
    expect(screen.getByTestId('status')).toHaveClass('status--error')
    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()
  })

  // T5 (window-pagination-plan.md): aceptación — el botón pasa por el mismo
  // planificador que la ventana (D1) y el proveedor recibe 1 HTTP = 1 página.
  it('una descarga de 2 años se pagina contra el exchange y supera las 1000 velas', async () => {
    const { fetchImpl } = renderApp()
    fetchImpl.mockImplementation(rangeAwareFetch)

    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2024-01-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2025-12-31' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('descargadas'), {
      timeout: 5_000,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(18) // 17544 velas → 18 páginas de ≤ 1000
    expect(await repository.count(Instrument.of('BTC', 'USDT'), Timeframe.HOUR)).toBe(17_544)
    expect(screen.getByTestId('status')).toHaveTextContent('17544 velas descargadas')
  })

  it('una cuota durante la descarga avisa en el sidebar y conserva lo ya guardado', async () => {
    let saves = 0
    const original = repository.save.bind(repository)
    const spy = vi
      .spyOn(repository, 'save')
      .mockImplementation((instrument, timeframe, candles) => {
        saves += 1
        if (saves === 2) throw new DOMException('full', 'QuotaExceededError')
        return original(instrument, timeframe, candles)
      })

    try {
      const { fetchImpl } = renderApp()
      // Con fechas el rango son 1104 velas → 2 páginas: la 1ª se guarda y la
      // 2ª topa con la cuota (sin fechas D5 ahora es 1 sola página).
      fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2024-01-01' } })
      fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2024-02-15' } })
      fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('Almacenamiento lleno'),
      )
      expect(screen.getByTestId('status')).toHaveClass('status--error')
      expect(fetchImpl).toHaveBeenCalledTimes(2) // para en la 2ª página
      expect(screen.getByText('1 velas')).toBeInTheDocument() // lo de la 1ª página se ve
    } finally {
      spy.mockRestore()
    }
  })

  it('importa un CSV, lo guarda y lo muestra', async () => {
    renderApp()

    const input = screen.getByLabelText('Fichero')
    const file = new File(
      [
        'time,open,high,low,close,volume\n1700000000000,100,110,90,105,42\n1700003600000,105,115,100,110,55',
      ],
      'velas.csv',
      { type: 'text/csv' },
    )
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Importar' }))

    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('2 velas importadas'),
    )
    expect(screen.getByText('2 velas')).toBeInTheDocument()
    expect(await repository.count(Instrument.of('BTC', 'USDT'), Timeframe.HOUR)).toBe(2)
  })

  it('muestra el error de un CSV inválido', async () => {
    renderApp()

    const input = screen.getByLabelText('Fichero')
    const file = new File(['timestamp,close\nnope,105'], 'mal.csv', { type: 'text/csv' })
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Importar' }))

    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('no contiene velas válidas'),
    )
    expect(screen.getByTestId('status')).toHaveClass('status--error')
  })

  it('activa los indicadores y dibuja sus series en el gráfico', async () => {
    await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [
      candle(1_700_000_000_000),
      candle(1_700_003_600_000),
    ])
    renderApp()

    // Por defecto solo el SMA está activo: velas, volumen y una línea.
    await waitFor(() => expect(chartMock.addSeries).toHaveBeenCalledTimes(3))

    fireEvent.click(screen.getByRole('checkbox', { name: /RSI/ }))

    // Se añade la serie del RSI en el panel inferior (índice 1).
    expect(chartMock.addSeries).toHaveBeenCalledTimes(4)
    expect(chartMock.addSeries.mock.calls[3]?.[2]).toBe(1)
    expect(chartMock.addSeries.mock.calls[3]?.[0]).toBe('LineSeries')
  })

  it('desactiva el indicador y elimina su serie', async () => {
    await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [candle(1_700_000_000_000)])
    renderApp()

    await waitFor(() => expect(chartMock.addSeries).toHaveBeenCalledTimes(3))
    fireEvent.click(screen.getByRole('checkbox', { name: /SMA/ }))

    expect(chartMock.removeSeries).toHaveBeenCalledTimes(1)
  })

  it('refleja el instrumento y timeframe seleccionados en el destino del CSV', () => {
    renderApp()

    expect(screen.getByTestId('csv-target')).toHaveTextContent('BTC/USDT · 1h')

    fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '4h' } })

    expect(screen.getByTestId('csv-target')).toHaveTextContent('BTC/USDT · 4h')
  })

  describe('previsualización de estrategia en el área principal (ampliación)', () => {
    /** Abre la sección Estrategias y pulsa Nueva (editor abierto). */
    function openEditor() {
      fireEvent.click(screen.getByRole('button', { name: 'Estrategias' }))
      fireEvent.click(screen.getByRole('button', { name: 'Nueva estrategia' }))
    }

    it('abrir el editor muestra el preview en la pestaña Gráfico en lugar del chart', () => {
      renderApp()
      expect(screen.getByTestId('chart-empty')).toBeInTheDocument()

      openEditor()

      expect(screen.getByTestId('strategy-preview')).toBeInTheDocument()
      expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Gráfico' })).toHaveAttribute('aria-selected', 'true')
    })

    it('abrir el editor estando en otra pestaña auto-conmuta a Gráfico', () => {
      renderApp()

      fireEvent.click(screen.getByRole('tab', { name: 'Backtest' }))
      expect(screen.getByRole('tab', { name: 'Backtest' })).toHaveAttribute('aria-selected', 'true')

      openEditor()

      expect(screen.getByRole('tab', { name: 'Gráfico' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByTestId('strategy-preview')).toBeInTheDocument()
    })

    it('el draft en vivo del editor alimenta el preview (periodo inválido → nota)', async () => {
      await repository.save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [
        candle(1_700_000_000_000),
        candle(1_700_003_600_000),
      ])
      renderApp()
      await waitForChartData()
      openEditor()

      expect(screen.queryByTestId('preview-note')).not.toBeInTheDocument()

      fireEvent.change(screen.getByLabelText('Indicador 1 periodo'), {
        target: { value: '0' },
      })

      const note = screen.getByTestId('preview-note')
      expect(note).toHaveTextContent('Omitidos:')
      expect(note).toHaveTextContent('indicador fast')
    })

    it('cerrar el editor restaura el chart de la pestaña Gráfico', () => {
      renderApp()
      openEditor()
      expect(screen.getByTestId('strategy-preview')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

      expect(screen.queryByTestId('strategy-preview')).not.toBeInTheDocument()
      expect(screen.getByTestId('chart-empty')).toBeInTheDocument()
    })

    it('cambiar de pestaña con el editor abierto: los cambios de draft no fuerzan volver', () => {
      renderApp()
      openEditor()
      expect(screen.getByTestId('strategy-preview')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('tab', { name: 'Backtest' }))

      fireEvent.change(screen.getByLabelText('Indicador 1 periodo'), {
        target: { value: '0' },
      })

      expect(screen.getByRole('tab', { name: 'Backtest' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.queryByTestId('strategy-preview')).not.toBeInTheDocument()
    })
  })

  describe('viewport de la ventana (zoom persistente, T3)', () => {
    /** Handler del rango visible del chart recién montado. */
    function rangeHandler(): (visible: { from: number; to: number } | null) => void {
      return chartMock.timeScaleMock.subscribeVisibleTimeRangeChange.mock.calls.at(-1)?.[0] as never
    }

    /** Rango en segundos (como lo emite lightweight-charts) sobre la serie sembrada. */
    function visibleRange(fromIndex: number, toIndex: number) {
      const base = 1_700_000_000_000 + fromIndex * 3_600_000
      const end = 1_700_000_000_000 + toIndex * 3_600_000
      return { from: base / 1000, to: end / 1000 }
    }

    it('el zoom de la pestaña Gráfico sobrevive a cambiar de pestaña y volver', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()
      const handler = rangeHandler()
      expect(handler).toBeDefined()
      const fitBefore = chartMock.timeScaleMock.fitContent.mock.calls.length

      act(() => handler(visibleRange(3, 6)))

      fireEvent.click(screen.getByRole('tab', { name: 'Backtest' }))
      fireEvent.click(screen.getByRole('tab', { name: 'Gráfico' }))

      // Chart remontado: aplica el rango guardado en lugar de fitContent.
      expect(chartMock.timeScaleMock.setVisibleRange).toHaveBeenLastCalledWith({
        from: 1_700_010_800,
        to: 1_700_021_600,
      })
      expect(chartMock.timeScaleMock.fitContent.mock.calls.length).toBe(fitBefore)
    })

    it('cambiar de indicador no resetea el zoom (invariante existente)', async () => {
      await seedCandles()
      renderApp()
      const handler = rangeHandler()
      const fitBefore = chartMock.timeScaleMock.fitContent.mock.calls.length

      act(() => handler(visibleRange(2, 5)))
      const zoomed = chartMock.timeScaleMock.setVisibleRange.mock.calls.length

      fireEvent.click(screen.getByRole('checkbox', { name: /RSI/ }))

      // El zoom se reaplica (setVisibleRange) pero ni el eco ni el indicador re-hacen fitContent.
      expect(chartMock.timeScaleMock.setVisibleRange.mock.calls.length).toBe(zoomed)
      expect(chartMock.timeScaleMock.fitContent.mock.calls.length).toBe(fitBefore)
    })

    it('panear hacia el futuro no recorta el hueco ni cambia la escala', async () => {
      await seedCandles() // 9 velas: la última en el índice 8
      renderApp()
      const handler = rangeHandler()
      const fitBefore = chartMock.timeScaleMock.fitContent.mock.calls.length
      const appliedBefore = chartMock.timeScaleMock.setVisibleRange.mock.calls.length

      // El chart reporta `to` recortado a la última vela, pero su viewport real
      // sigue con hueco a la derecha: la ventana lo adopta sin re-aplicarlo.
      act(() => handler(visibleRange(3, 8)))

      expect(chartMock.timeScaleMock.setVisibleRange.mock.calls.length).toBe(appliedBefore)
      expect(chartMock.timeScaleMock.fitContent.mock.calls.length).toBe(fitBefore)
    })

    it('recargar datos con la ventana posicionada no vuelve a aplicar el viewport', async () => {
      await seedCandles()
      renderApp()
      const handler = rangeHandler()

      act(() => handler(visibleRange(2, 5)))
      const applied = chartMock.timeScaleMock.setVisibleRange.mock.calls.length
      const fitBefore = chartMock.timeScaleMock.fitContent.mock.calls.length

      // Descarga manual: las velas cambian de identidad, el rango no.
      fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('descargadas'))

      expect(chartMock.timeScaleMock.setVisibleRange.mock.calls.length).toBe(applied)
      expect(chartMock.timeScaleMock.fitContent.mock.calls.length).toBe(fitBefore)
    })
  })

  describe('auto-fetch de la ventana (T4)', () => {
    /** Handler del rango visible del chart recién montado. */
    function rangeHandler(): (visible: { from: number; to: number } | null) => void {
      return chartMock.timeScaleMock.subscribeVisibleTimeRangeChange.mock.calls.at(-1)?.[0] as never
    }

    // Reporte (2026-12-18): al abrir tras días sin usar, el auto-fetch puenteaba
    // desde la última vela persistida hasta hoy, página a página (3-5 llamadas
    // consecutivas). Decisión (plan `anchored-window-fetch-plan.md`, D1): con el
    // rango llegando al presente solo se pide la última `pageSize` velas.
    describe('reporte: llamadas consecutivas hasta la fecha actual (T1)', () => {
      const step = Timeframe.MINUTE.ms

      /** fetch de 1m: páginas de hasta `limit` velas con paso de 1 minuto. */
      function minuteFetch() {
        return async (url: string): Promise<Response> => {
          const params = new URL(String(url)).searchParams
          const from = Number(params.get('startTime'))
          const to = Number(params.get('endTime'))
          const limit = Number(params.get('limit'))
          const total = Math.min(limit, Math.floor((to - from) / step) + 1)
          return jsonResponse(
            Array.from({ length: total }, (_, i) => {
              const t = from + i * step
              return [t, '100', '110', '90', '105', '42', t + step - 1, '0', 1, '0', '0', '0']
            }),
          )
        }
      }

      it('con datos de hace2 días y el rango hasta hoy pide solo la última página', async () => {
        const now = Date.now()
        const lastOld = Math.floor((now - 2 * 86_400_000) / step) * step
        const firstOld = lastOld - 999 * step
        await repository.save(
          Instrument.of('BTC', 'USDT'),
          Timeframe.MINUTE,
          Array.from({ length: 1000 }, (_, i) => candle(firstOld + i * step, 100)),
        )
        chartEvents.emitRangeOnFitContent = true
        const { fetchImpl } = renderApp()
        fetchImpl.mockImplementation(minuteFetch())

        fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '1m' } })
        await waitFor(() =>
          expect(seriesMock.created[0]?.setData).toHaveBeenCalledWith(
            expect.arrayContaining([expect.objectContaining({ time: firstOld / 1000 })]),
          ),
        )
        // Dejar estabilizar la carga (incluido el borde de fitContent) y aislar
        // lo que dispare la extensión del rango hasta hoy.
        await new Promise((resolve) => setTimeout(resolve, 300))
        fetchImpl.mockClear()

        // Lo que el chart real emite al extenderse el borde hasta el presente.
        act(() => rangeHandler()({ from: firstOld / 1000, to: Math.floor(now / 1000) }))

        await waitFor(() => expect(fetchImpl).toHaveBeenCalled(), { timeout: 8_000 })
        await new Promise((resolve) => setTimeout(resolve, 1_500))

        // Antes del fix:3 llamadas caminando [última vela → hoy]. Después:1,
        // anclada a hoy — no a la última fecha consultada.
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        const url = new URL(String(fetchImpl.mock.calls[0]?.[0]))
        const start = Number(url.searchParams.get('startTime'))
        expect(start).toBeGreaterThanOrEqual(now - 999 * step) // ventana de pageSize desde hoy
        expect(start).toBeGreaterThan(lastOld) // no arranca en la última vela persistida
        expect(Number(url.searchParams.get('endTime'))).toBeGreaterThanOrEqual(now - step)
      })
    })

    it('sobre un hueco descarga solo ese rango y lo refleja en el sidebar', async () => {
      await seedCandles([100, 100, 100, 90]) // 4 velas: el rango ampliado incluye el hueco
      const { fetchImpl } = renderApp()

      // El usuario amplía el viewport hasta la vela 8 (solo existen 0–3).
      act(() =>
        rangeHandler()({
          from: 1_700_000_000_000 / 1000,
          to: (1_700_000_000_000 + 8 * 3_600_000) / 1000,
        }),
      )

      await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
      const url = new URL(String(fetchImpl.mock.calls[0]?.[0]))
      // Arranca en la vela límite (índice3): re-pide por si llegó incompleta.
      expect(url.searchParams.get('startTime')).toBe(String(1_700_000_000_000 + 3 * 3_600_000))
      expect(url.searchParams.get('endTime')).toBe(String(1_700_000_000_000 + 8 * 3_600_000))
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('velas cargadas de BTC/USDT'),
      )
    })

    it('un gesto del chart hace una sola petición: nada mientras se arrastra', async () => {
      await seedCandles([100, 100, 100, 90]) // 4 velas: el rango ampliado incluye el hueco
      const { fetchImpl } = renderApp()
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      const handler = rangeHandler()

      fireEvent.pointerDown(container as Element, { clientX: 10, clientY: 100 })
      act(() =>
        handler({
          from: 1_700_000_000_000 / 1000,
          to: (1_700_000_000_000 + 5 * 3_600_000) / 1000,
        }),
      )
      act(() =>
        handler({
          from: 1_700_000_000_000 / 1000,
          to: (1_700_000_000_000 + 8 * 3_600_000) / 1000,
        }),
      )
      expect(fetchImpl).not.toHaveBeenCalled()

      fireEvent.pointerUp(window, { clientX: 60, clientY: 100 })

      // Una sola pasada al soltar, con el último rango del gesto.
      await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
      const url = new URL(String(fetchImpl.mock.calls[0]?.[0]))
      // Arranca en la vela límite (índice3): re-pide por si llegó incompleta.
      expect(url.searchParams.get('startTime')).toBe(String(1_700_000_000_000 + 3 * 3_600_000))
      expect(url.searchParams.get('endTime')).toBe(String(1_700_000_000_000 + 8 * 3_600_000))
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('velas cargadas de BTC/USDT'),
      )
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('un fallo de auto-carga muestra el error y el botón Reintentar', async () => {
      await seedCandles([100, 100, 100, 90])
      const getCandles = vi
        .fn<MarketDataProvider['getCandles']>()
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce([])
      renderApp(fakeProvider({ pageSize: 1000, getCandles }))

      act(() =>
        rangeHandler()({
          from: 1_700_000_000_000 / 1000,
          to: (1_700_000_000_000 + 8 * 3_600_000) / 1000,
        }),
      )

      const status = await screen.findByTestId('status')
      expect(status).toHaveTextContent('boom')
      expect(status).toHaveClass('status--error')

      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))

      await waitFor(() => expect(getCandles).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('velas cargadas'))
      expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    })

    it('cambiar a un timeframe menor no dispara auto-fetch con velas de otro timeframe', async () => {
      await seedCandles(Array.from({ length: 200 }, () => 100)) // 200 velas de 1h
      chartEvents.emitRangeOnFitContent = true // el chart real emite el rango en fitContent
      const { fetchImpl } = renderApp()

      fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '1m' } })
      await act(async () => {})

      expect(screen.getByLabelText('Timeframe')).toHaveValue('1m')
      // Sin serie mezclada (1m con velas de 1h) no hay «huecos» que rellenar.
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('un rango ancho emitido por el chart se acota y se completa en páginas (D2)', async () => {
      const { fetchImpl } = renderApp()
      fetchImpl.mockImplementation(rangeAwareFetch)

      // 6000 velas en pantalla: más que el ancho máximo de la ventana. Base
      // epoch alineada — las páginas se alinean a la rejilla (T1), un rango
      // desalineado recortaría las velas de los bordes (4998 en vez de 5000).
      const base = 1_700_002_800_000
      act(() =>
        rangeHandler()({
          from: base / 1000,
          to: (base + 5_999 * 3_600_000) / 1000,
        }),
      )

      await waitFor(
        () => expect(screen.getByTestId('status')).toHaveTextContent('5000 velas cargadas'),
        {
          timeout: 5_000,
        },
      )
      expect(fetchImpl).toHaveBeenCalledTimes(5) // el acote deja 5000 → 5 páginas
      expect(await repository.count(Instrument.of('BTC', 'USDT'), Timeframe.HOUR)).toBe(5_000)
      // Ninguna página pide por debajo del tramo acotado (se preserva `to`).
      const clampedFrom = base + 1_000 * 3_600_000
      for (const [url] of fetchImpl.mock.calls) {
        expect(Number(new URL(String(url)).searchParams.get('startTime'))).toBeGreaterThanOrEqual(
          clampedFrom,
        )
      }
    })

    // Reproducción del reporte: con el proveedor por defecto (IndexedDB), el
    // auto-fetch de zoom/pan debe acumular en la base — no solo pintarse.
    it('el auto-fetch de la ventana guarda en IndexedDB y acumula con cada gesto', async () => {
      uiStorage.removeItem('ui:candle-store') // sin elección → default: IndexedDB
      const factory = new IDBFactory()
      const idb = new IndexedDbCandleRepository(factory)
      const { fetchImpl } = renderApp(undefined, idb)
      fetchImpl.mockImplementation(rangeAwareFetch)
      const base = 1_700_002_800_000

      // Primer gesto: 10 velas de hueco → se pintan y se guardan.
      act(() => rangeHandler()({ from: base / 1000, to: (base + 9 * 3_600_000) / 1000 }))
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('velas cargadas'))
      expect(await idb.count(Instrument.of('BTC', 'USDT'), Timeframe.HOUR)).toBe(10)

      // Segundo gesto (zoom out): hueco nuevo → se acumula, no se reemplaza.
      act(() => rangeHandler()({ from: base / 1000, to: (base + 19 * 3_600_000) / 1000 }))
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('10 velas cargadas'),
      )
      expect(await idb.count(Instrument.of('BTC', 'USDT'), Timeframe.HOUR)).toBe(20)

      // Una instancia nueva sobre la misma base (lo que vería tras recargar).
      expect(
        await new IndexedDbCandleRepository(factory).count(
          Instrument.of('BTC', 'USDT'),
          Timeframe.HOUR,
        ),
      ).toBe(20)
    })
  })

  describe('storage de estrategias corrupto (arranque tolerante)', () => {
    /** Simula el caso real: spec legado guardado sin campo `name`. */
    function corruptOne() {
      strategiesStorage.setItem('strategies:legacy', JSON.stringify({ version: 1 }))
    }

    it('una entrada corrupta no tumba la app: arranca, avisa y lista las válidas', () => {
      corruptOne()
      renderApp()

      // La app arranca (antes: excepción no capturada en useState → pantalla blanca).
      expect(screen.getByTestId('chart-empty')).toBeInTheDocument()
      const warning = screen.getByTestId('storage-warning')
      expect(warning).toHaveTextContent('1 estrategia ignorada')
      // La estrategia válida sigue disponible.
      expect(screen.getByTestId('strategy-list')).toHaveTextContent('sma-cross@1')
    })

    it('Reparar elimina la clave corrupta y retira el aviso', () => {
      corruptOne()
      renderApp()

      fireEvent.click(
        within(screen.getByTestId('storage-warning')).getByRole('button', { name: 'Reparar' }),
      )

      expect(screen.queryByTestId('storage-warning')).not.toBeInTheDocument()
      expect(strategiesStorage.getItem('strategies:legacy')).toBeNull()
      expect(screen.getByTestId('strategy-list')).toHaveTextContent('sma-cross@1')
    })

    it('solo entradas corruptas → Reparar re-siembra la demo', () => {
      strategiesStorage.clear()
      corruptOne()
      renderApp()

      expect(screen.getByTestId('storage-warning')).toHaveTextContent('1 estrategia ignorada')

      fireEvent.click(
        within(screen.getByTestId('storage-warning')).getByRole('button', { name: 'Reparar' }),
      )

      expect(screen.queryByTestId('storage-warning')).not.toBeInTheDocument()
      expect(screen.getByTestId('strategy-list')).toHaveTextContent('sma-cross@1')
    })
  })

  describe('Fixed Range Volume Profile', () => {
    it('flujo completo: armar desde el panel, dos clics en el chart y el rango en la lista', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      fireEvent.click(screen.getByRole('button', { name: 'Rango FRVP' }))

      // Primer clic ancla (vela 0) y segundo cierra (vela 1): rango en ms UTC.
      clickChart(1_700_000_000)
      clickChart(1_700_003_600)

      expect(screen.getByTestId('profile-list')).toHaveTextContent(
        '2023-11-14 22:13 → 2023-11-14 23:13',
      )
      // El modo queda desarmado tras cerrar el rango.
      expect(screen.getByRole('button', { name: 'Rango FRVP' })).toHaveAttribute(
        'aria-pressed',
        'false',
      )

      fireEvent.click(screen.getByRole('button', { name: 'Borrar rango' }))
      expect(screen.queryByTestId('profile-list')).not.toBeInTheDocument()
      expect(screen.getByText('Sin rangos dibujados.')).toBeInTheDocument()
    })

    it('el perfil dibujado se selecciona desde el chart y se resalta en la lista', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      // Se dibuja un rango entre las velas 0 y 1 (dos clics con el modo armado).
      fireEvent.click(screen.getByRole('button', { name: 'Rango FRVP' }))
      clickChart(1_700_000_000)
      clickChart(1_700_003_600)
      expect(screen.getByTestId('profile-list')).toBeInTheDocument()

      // Coordenadas del perfil: 60 px por vela desde la primera y 300 − precio.
      // El canal trabaja en segundos: una vela = 3 600 s = 60 px.
      timeScaleMock.timeToCoordinate.mockImplementation(
        (seconds) => ((seconds - 1_700_000_000) / 3_600) * 60,
      )
      seriesMock.created[0]?.priceToCoordinate.mockImplementation((price) => 300 - price)
      const primitive = seriesMock.created[0]?.attachPrimitive.mock.calls[0]?.[0] as {
        setSelected: (id: string | null) => void
      }
      const setSelected = vi.spyOn(primitive, 'setSelected')

      // Clic en el centro del perfil (x 0–60, y 190–220).
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      fireEvent.pointerDown(container as Element, { clientX: 30, clientY: 205 })
      fireEvent.click(container as Element, { clientX: 30, clientY: 205 })

      // La selección llega al chart (MainArea → ChartView) y la lista la respalta.
      expect(setSelected).toHaveBeenCalledWith(expect.stringMatching(/^vp\d+$/))
      expect(screen.getByTestId('profile-list').querySelector('li')?.className).toContain(
        'is-selected',
      )
    })

    it('un perfil con el fin en el hueco persiste y vuelve a pintarse', async () => {
      await seedCandles()
      uiStorage.setItem(
        'ui:chart-state',
        JSON.stringify({
          v: 1,
          instrument: 'BTC/USDT',
          timeframe: '1h',
          view: 'chart',
          indicators: DEFAULT_INDICATOR_SETTINGS,
          profiles: [
            {
              id: 'vp9',
              from: 1_700_000_000_000,
              to: 1_700_036_000_000,
              toExclusive: 1_700_039_600_000,
            },
          ],
          profileSettings: DEFAULT_VOLUME_PROFILE_SETTINGS,
          boxes: [],
          boxStyle: DEFAULT_BOX_STYLE,
          ranges: {},
          rangePair: 'BTC/USDT:1h',
        }),
      )

      renderApp()
      await waitForChartData()

      // La lista conserva el rango escrito (10 h más allá de la última vela)…
      expect(screen.getByTestId('profile-list')).toHaveTextContent(
        '2023-11-14 22:13 → 2023-11-15 08:13',
      )
      // …y el primitive lo recibe: vuelve a tener contenido que pintar.
      const primitive = seriesMock.created[0]?.attachPrimitive.mock.calls[0]?.[0] as {
        paneViews(): { renderer(): unknown }[]
      }
      expect(primitive.paneViews()[0]?.renderer()).not.toBeNull()
    })
  })

  describe('Cajas de posición', () => {
    it('una posición creada con un clic conserva sus niveles tras recargar', async () => {
      await seedCandles()
      const first = renderApp()
      await waitForChartData()
      seriesMock.created[0]?.coordinateToPrice.mockImplementation((y) => 300 - y)

      // Armar «Long» desde la toolbar y crear con un clic: x en «segundos»
      // (canal identidad) y y = 100 → precio 200 (300 − 100).
      fireEvent.click(screen.getByRole('button', { name: 'Posiciones' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Long' }))
      clickChart(1_700_000_000)

      first.unmount()
      const setBoxes = vi.spyOn(BoxDrawingPrimitive.prototype, 'setBoxes')
      try {
        renderApp()

        expect(setBoxes).toHaveBeenCalledWith([
          expect.objectContaining({ kind: 'long', entry: 200, stop: 80, target: 320 }),
        ])
      } finally {
        setBoxes.mockRestore()
      }
    })
  })

  describe('Cajas dibujables', () => {
    it('flujo completo: armar desde el panel, dos clics y la caja en la lista', async () => {
      await seedCandles()
      renderApp()
      // El precio del clic sale de `series.coordinateToPrice(y)`; el mock da `null` por defecto.
      seriesMock.created[0]?.coordinateToPrice.mockImplementation((y) => 300 - y)

      fireEvent.click(screen.getByRole('button', { name: 'Caja' }))
      clickChart(1_700_000_000)
      clickChart(1_700_003_600)

      expect(screen.getByTestId('box-list')).toHaveTextContent('Caja 1')
      // El modo queda desarmado y la caja nueva, seleccionada.
      expect(screen.getByRole('button', { name: 'Caja' })).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByText('Estilo de la caja seleccionada')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Borrar caja 1' }))
      expect(screen.queryByTestId('box-list')).not.toBeInTheDocument()
      expect(screen.getByText('Sin cajas dibujadas.')).toBeInTheDocument()
    })

    it('la geometría redimensionada sobrevive a una recarga', async () => {
      await seedCandles()
      const first = renderApp()
      seriesMock.created[0]?.coordinateToPrice.mockImplementation((y) => 300 - y)
      // El canal trabaja en segundos: una vela = 3 600 s = 60 px (los dos sentidos).
      timeScaleMock.timeToCoordinate.mockImplementation(
        (seconds) => ((seconds - 1_700_000_000) / 3_600) * 60,
      )
      seriesMock.created[0]?.priceToCoordinate.mockImplementation((price) => 300 - price)

      // Caja entre las velas 0 y 1 (con el canal identidad, la x son segundos).
      fireEvent.click(screen.getByRole('button', { name: 'Caja' }))
      clickChart(1_700_000_000)
      clickChart(1_700_003_600)

      // Arrastra el tirador derecho (x = borde derecho = 60 px) hasta la vela 2.
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      fireEvent.pointerDown(container as Element, { clientX: 60, clientY: 100 })
      fireEvent.pointerMove(container as Element, { clientX: 1_700_007_200, clientY: 100 })
      fireEvent.pointerUp(window, { clientX: 1_700_007_200, clientY: 100 })

      first.unmount()
      const setBoxes = vi.spyOn(BoxDrawingPrimitive.prototype, 'setBoxes')
      try {
        renderApp()

        expect(setBoxes).toHaveBeenCalledWith([
          expect.objectContaining({ from: 1_700_000_000_000, to: 1_700_007_200_000 }),
        ])
      } finally {
        setBoxes.mockRestore()
      }
    })
  })

  // T8 (multi-provider-plan): aceptación — el usuario elige proveedor, ve sus
  // activos y lee precios; catálogo y velas se persisten y se leen primero.
  describe('multi-proveedor (T8)', () => {
    /** Opciones del datalist de instrumentos tal y como las ve el usuario. */
    function suggestions(): (string | null)[] {
      return [...document.querySelectorAll('#data-controls__instruments option')].map((option) =>
        option.getAttribute('value'),
      )
    }

    /** `fetch` que falla: simula «red apagada» para comprobar que no hace falta. */
    const offlineFetch = vi.fn(async (): Promise<Response> => {
      throw new TypeError('red apagada')
    })

    /** Registra App con un catálogo compartido entre montajes (misma fábrica). */
    function renderWithCatalog(
      catalogRepository: InstrumentCatalogRepository,
      providers: {
        binance: MarketDataProvider
        bybit: MarketDataProvider
        simplefx?: MarketDataProvider
      },
      storage: MemoryStorage,
    ) {
      return render(
        <App
          createProviders={() => ({
            ...providers,
            bitget: fakeProvider({ id: 'bitget' }),
            simplefx: providers.simplefx ?? fakeProvider({ id: 'simplefx' }),
          })}
          repositories={{
            storage: new StorageCandleRepository(storage),
            indexeddb: new IndexedDbCandleRepository(new IDBFactory()),
          }}
          catalogRepository={catalogRepository}
          experiments={experiments}
          strategies={strategies}
          uiStorage={storage}
        />,
      )
    }

    it('elegir Bybit muestra sus activos y la descarga pasa por BybitProvider', async () => {
      const binanceList = vi.fn<MarketDataProvider['listInstruments']>(async () => [
        Instrument.of('DOGE', 'USDT'),
      ])
      const bybitList = vi.fn<MarketDataProvider['listInstruments']>(async () => [
        Instrument.of('ETH', 'USDT'),
        Instrument.of('ADA', 'USDT'),
      ])
      const bybitCandles = vi.fn<MarketDataProvider['getCandles']>(async () => [candle(1_000)])
      const catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
      const storage = new MemoryStorage()
      storage.setItem('ui:candle-store', 'storage')
      renderWithCatalog(
        catalogRepository,
        {
          binance: fakeProvider({ listInstruments: binanceList }),
          bybit: fakeProvider({
            id: 'bybit',
            listInstruments: bybitList,
            getCandles: bybitCandles,
          }),
        },
        storage,
      )

      // Catálogo de Binance cargado (DOGE no está en las sugerencias fijas).
      await waitFor(() => expect(suggestions()).toContain('DOGE/USDT'))
      expect(binanceList).toHaveBeenCalledTimes(1)

      fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'bybit' } })

      await waitFor(() => expect(suggestions()).toEqual(['ADA/USDT', 'ETH/USDT']))
      expect(bybitList).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

      await waitFor(() => expect(bybitCandles).toHaveBeenCalledTimes(1))
    })

    it('elegir SimpleFX descarga contra candles-core (datos sin API key)', async () => {
      const sfxFetch = vi.fn(async (url: string) =>
        String(url).includes('instruments.json')
          ? jsonResponse({ '1': { symbol: 'BTCUSD', priceCurrency: 'USD' } })
          : jsonResponse({
              data: [{ time: 1_700_000_000, open: 100, high: 110, low: 90, close: 105, size: 42 }],
              code: 200,
              message: 'OK',
            }),
      )
      const catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
      const storage = new MemoryStorage()
      storage.setItem('ui:candle-store', 'storage')
      renderWithCatalog(
        catalogRepository,
        {
          binance: fakeProvider({ listInstruments: async () => [] }),
          bybit: fakeProvider({ id: 'bybit', listInstruments: async () => [] }),
          simplefx: new SimpleFXProvider({ fetch: sfxFetch }),
        },
        storage,
      )

      fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'simplefx' } })

      // Catálogo derivado de `instruments.json` (BTCUSD + USD → BTC/USD), sin clave.
      await waitFor(() => expect(suggestions()).toContain('BTC/USD'))

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'BTC/USD' } })
      fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

      await waitFor(() =>
        expect(
          sfxFetch.mock.calls.some(([url]) =>
            String(url).startsWith('https://candles-core.simplefx.com/api/v3/candles'),
          ),
        ).toBe(true),
      )
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('descargadas'))
    })

    it('las velas de Binance no se ven desde Bybit (serie por proveedor)', async () => {
      const storage = new MemoryStorage()
      storage.setItem('ui:candle-store', 'storage')
      await new StorageCandleRepository(storage).save(
        Instrument.of('BTC', 'USDT'),
        Timeframe.HOUR,
        [candle(1_700_000_000_000)],
      )
      const catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
      renderWithCatalog(
        catalogRepository,
        {
          binance: fakeProvider({ listInstruments: async () => [] }),
          bybit: fakeProvider({ id: 'bybit', listInstruments: async () => [] }),
        },
        storage,
      )
      await waitForChartData()

      fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'bybit' } })

      // La serie expuesta vacía (guard anti-mezcla): nada de Binance en Bybit.
      await waitFor(() => expect(screen.getByTestId('chart-empty')).toBeInTheDocument())
    })

    it('con la red apagada el catálogo se sirve desde IndexedDB sin llamar (leer primero)', async () => {
      const catalogRepository = new InstrumentCatalogRepository(new IDBFactory())
      await catalogRepository.save('binance', [Instrument.of('BTC', 'USDT')], Date.now())
      const storage = new MemoryStorage()
      storage.setItem('ui:candle-store', 'storage')

      // Montaje con la red apagada: el catálogo fresco viene del repo y no se
      // intenta ni el catálogo ni ninguna vela.
      const first = renderWithCatalog(
        catalogRepository,
        {
          binance: new BinanceProvider({ fetch: offlineFetch as unknown as FetchLike }),
          bybit: new BybitProvider({ fetch: offlineFetch as unknown as FetchLike }),
        },
        storage,
      )
      await waitFor(() => expect(suggestions()).toContain('BTC/USDT'))
      expect(offlineFetch).not.toHaveBeenCalled()
      first.unmount()

      // «Recarga»: sigue sin pedirse nada a la API.
      const reloadList = vi.fn<MarketDataProvider['listInstruments']>(async () => {
        throw new TypeError('no debería llamarse')
      })
      renderWithCatalog(
        catalogRepository,
        {
          binance: fakeProvider({ listInstruments: reloadList, getCandles: async () => [] }),
          bybit: fakeProvider({ id: 'bybit', listInstruments: reloadList }),
        },
        storage,
      )

      await waitFor(() => expect(suggestions()).toContain('BTC/USDT'))
      expect(reloadList).not.toHaveBeenCalled()
      expect(offlineFetch).not.toHaveBeenCalled()
    })

    it('una clave legada no se lee: las velas viven en el esquema nuevo (D10)', async () => {
      const storage = new MemoryStorage()
      storage.setItem('ui:candle-store', 'storage')
      // Velas del esquema anterior (sin segmento de proveedor).
      storage.setItem(
        'candles:BTC/USDT:1h',
        JSON.stringify([
          { time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
        ]),
      )
      renderWithCatalog(
        new InstrumentCatalogRepository(new IDBFactory()),
        {
          binance: fakeProvider({ listInstruments: async () => [] }),
          bybit: fakeProvider({ id: 'bybit', listInstruments: async () => [] }),
        },
        storage,
      )

      // Lo legado no aparece (sin migración, sin lectura).
      await waitFor(() => expect(screen.getByTestId('chart-empty')).toBeInTheDocument())

      // El esquema nuevo sí: guardar con la vista acotada y releer.
      await new StorageCandleRepository(storage)
        .forProvider('binance')
        .save(Instrument.of('BTC', 'USDT'), Timeframe.HOUR, [candle(1_700_000_000_000)])
      fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '1m' } })
      fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '1h' } })

      await waitForChartData()
    })
  })

  // T6 (live-feed-plan): aceptación — el tick llega hasta el chart, la
  // pestaña Replay no suscriba (D9) y la key del usuario llega al registry.
  describe('feed en vivo y API key (T6)', () => {
    const LAST_TIME = 1_700_000_000_000 + 8 * 3_600_000

    /** Monta App con Binance real (fetch + WS falsos) y captura el registry. */
    function renderLive() {
      const { factory, sockets } = fakeWebSocketFactory()
      const fetchImpl = vi.fn(async () => jsonResponse([kline(1_700_000_000_000)]))
      const provider = new BinanceProvider({
        fetch: fetchImpl as unknown as FetchLike,
        webSocket: factory,
      })
      const create = vi.fn(() => ({
        binance: provider,
        bybit: fakeProvider({ id: 'bybit' }),
        bitget: fakeProvider({ id: 'bitget' }),
        simplefx: fakeProvider({ id: 'simplefx' }),
      }))
      render(
        <App
          createProviders={create}
          repositories={{
            storage: repository,
            indexeddb: new IndexedDbCandleRepository(new IDBFactory()),
          }}
          catalogRepository={new InstrumentCatalogRepository(new IDBFactory())}
          experiments={experiments}
          strategies={strategies}
          uiStorage={uiStorage}
        />,
      )
      return { sockets, create, fetchImpl }
    }

    it('un mensaje kline actualiza la vela pintada en el chart', async () => {
      await seedCandles()
      const { sockets } = renderLive()
      await waitForChartData()
      const setData = seriesMock.created[0]?.setData as ReturnType<typeof vi.fn>
      setData.mockClear()

      sockets[0]?.message({
        e: 'kline',
        k: { t: LAST_TIME, o: '100', h: '110', l: '90', c: '999', v: '42' },
      })

      // El coalescer del feed (D10) guarda a los ~1 s; el repintado llega después.
      await waitFor(
        () =>
          expect(setData).toHaveBeenCalledWith(
            expect.arrayContaining([expect.objectContaining({ close: 999 })]),
          ),
        { timeout: 4000 },
      )
    })

    it('cambiar de timeframe cancela la suscripción vieja y abre la nueva', async () => {
      await seedCandles()
      const { sockets } = renderLive()
      await waitForChartData()
      expect(sockets).toHaveLength(1)
      expect(sockets[0]?.url).toContain('@kline_1h')

      fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '1d' } })

      await waitFor(() => expect(sockets).toHaveLength(2))
      expect(sockets[0]?.closed).toBe(true)
      expect(sockets[1]?.url).toContain('@kline_1d')
    })

    it('la pestaña Replay cancela el feed y no vuelve a suscribir (D9)', async () => {
      await seedCandles()
      const { sockets } = renderLive()
      await waitForChartData()
      expect(sockets).toHaveLength(1)

      fireEvent.click(screen.getByRole('tab', { name: 'Replay' }))

      await waitFor(() => expect(sockets[0]?.closed).toBe(true))
      expect(sockets).toHaveLength(1) // ninguna suscripción nueva en Replay
    })

    it('guardar una key la persiste y la pasa al registry (D7/D8)', async () => {
      const { create } = renderLive()

      fireEvent.change(screen.getByLabelText('Clave API'), { target: { value: 'mi-key' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar clave' }))

      expect(uiStorage.getItem('ui:provider-keys')).toBe(JSON.stringify({ binance: 'mi-key' }))
      expect(create).toHaveBeenCalledWith({ binance: 'mi-key' })
    })
  })

  // T5 (pair-chart-state-plan): aceptación — indicadores, cajas y rangos
  // viven por `par:proveedor`; cambiar de par/proveedor limpia y recupera.
  describe('estado del chart por par (T5)', () => {
    const RANGES_FROM = 1_700_002_800_000 // hora epoch alineada (como T0 en windowFetch)
    const RANGES_TO = RANGES_FROM + 8 * 3_600_000

    /** Dibuja una caja de extremo a extremo con la herramienta armada. */
    function drawBox() {
      // El mock de coordenadas da precio a los clics (mismo truco que los
      // tests de cajas existentes): sin él, `coordinateToPrice` es null.
      seriesMock.created[0]?.coordinateToPrice.mockImplementation((y) => 300 - y)
      fireEvent.click(screen.getByRole('button', { name: 'Caja' }))
      clickChart(RANGES_FROM)
      clickChart(RANGES_TO)
    }

    it('las cajas viven por par: cambiar limpia, volver las recupera', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      drawBox()
      expect(screen.getByTestId('box-list')).toHaveTextContent('Caja 1')

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })
      await waitFor(() => expect(screen.queryByTestId('box-list')).not.toBeInTheDocument())

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'BTC/USDT' } })
      await waitFor(() => expect(screen.getByTestId('box-list')).toHaveTextContent('Caja 1'))
    })

    it('los indicadores viven por par: cambiar limpia, volver los recupera', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      fireEvent.click(screen.getByRole('checkbox', { name: /RSI/ }))
      expect(screen.getByRole('checkbox', { name: /RSI/ })).toBeChecked()

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })
      await waitFor(() => expect(screen.getByRole('checkbox', { name: /RSI/ })).not.toBeChecked())

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'BTC/USDT' } })
      await waitFor(() => expect(screen.getByRole('checkbox', { name: /RSI/ })).toBeChecked())
    })

    it('al cambiar de par se aplica el rango persistido del destino y se piden sus velas (D7)', async () => {
      await seedCandles()
      // Entrada del par destino con un rango concreto.
      uiStorage.setItem(
        'ui:pair-state:ETH/USDT:binance',
        JSON.stringify({
          v: 1,
          indicators: DEFAULT_INDICATOR_SETTINGS,
          boxes: [],
          ranges: { chart: { from: RANGES_FROM, to: RANGES_TO } },
        }),
      )
      const { fetchImpl } = renderApp()
      await waitForChartData()

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })

      // ETH no tiene velas: el rango del destino dispara su petición (D7).
      await waitFor(() =>
        expect(fetchImpl).toHaveBeenCalledWith(expect.stringContaining(`startTime=${RANGES_FROM}`)),
      )
    })

    it('las cajas viven también por proveedor', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      drawBox()
      expect(screen.getByTestId('box-list')).toHaveTextContent('Caja 1')

      fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'bybit' } })
      await waitFor(() => expect(screen.queryByTestId('box-list')).not.toBeInTheDocument())

      fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'binance' } })
      await waitFor(() => expect(screen.getByTestId('box-list')).toHaveTextContent('Caja 1'))
    })

    it('un cambio sin esperar al debounce se persiste en la clave anterior al cambiar de par (D6)', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      drawBox()
      // Sin esperar los 300 ms del debounce: el flush del cambio escribe ya.
      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })

      // La entrada de BTC existe con la caja recién dibujada (el id de caja
      // es una secuencia global: no se fija el valor, solo que haya contenido).
      const stored = JSON.parse(uiStorage.getItem('ui:pair-state:BTC/USDT:binance') ?? 'null') as {
        boxes?: unknown[]
      } | null
      expect(stored?.boxes?.length).toBeGreaterThan(0)

      // Y al volver, la caja está (no dependió del timer).
      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'BTC/USDT' } })
      await waitFor(() => expect(screen.getByTestId('box-list')).toHaveTextContent('Caja 1'))
    })
  })

  // T6 (price-alerts-plan): aceptación — clic derecho → alerta en la lista →
  // precio que cruza → disparada con notificación; persistencia por par.
  describe('alertas de precio (T6)', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('el clic derecho crea una alerta que persiste por par', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()
      seriesMock.created[0]?.coordinateToPrice.mockImplementation(() => 45_000)
      openAlerts()
      expect(screen.getByTestId('alerts-empty')).toBeInTheDocument()

      addAlertFromChart()

      expect(screen.getByTestId('alert-list')).toHaveTextContent('45')
      expect(screen.getByTestId('alert-active')).toBeInTheDocument()
      // Persiste en la clave del par (D3).
      expect(uiStorage.getItem('ui:alert-state:BTC/USDT:binance')).toContain('45000')
    })

    it('cambiar de par muestra las alertas del destino (D3)', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()
      seriesMock.created[0]?.coordinateToPrice.mockImplementation(() => 45_000)
      openAlerts()
      addAlertFromChart()
      expect(screen.getByTestId('alert-list')).toBeInTheDocument()

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })

      await waitFor(() => expect(screen.getByTestId('alerts-empty')).toBeInTheDocument())

      fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'BTC/USDT' } })

      await waitFor(() => expect(screen.getByTestId('alert-list')).toBeInTheDocument())
    })

    it('un precio nuevo que cruza dispara: notificación + estado disparada (D5)', async () => {
      await seedCandles()
      const sent: string[] = []
      vi.stubGlobal(
        'Notification',
        class {
          static permission = 'granted'
          static requestPermission = vi.fn()
          constructor(title: string) {
            sent.push(title)
          }
        },
      )
      // Provider que devuelve una vela reciente muy por encima de la alerta.
      const fresh = Math.floor(Date.now() / 3_600_000) * 3_600_000
      const provider = fakeProvider({
        getCandles: async () => [
          Candle.from({
            time: fresh,
            open: 49_000,
            high: 51_000,
            low: 48_000,
            close: 50_000,
            volume: 100,
          }),
        ],
      })
      renderApp(provider)
      await waitForChartData()
      // Baseline = último cierre sembrado (100); alerta en 45 000.
      seriesMock.created[0]?.coordinateToPrice.mockImplementation(() => 45_000)
      addAlertFromChart()

      fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

      // Cruce 100 → 50 000 sobre 45 000: notificación y estado.
      await waitFor(() => expect(sent).toHaveLength(1))
      expect(sent[0]).toContain('Alerta BTC/USDT')
      openAlerts()
      expect(screen.getByTestId('alert-triggered')).toBeInTheDocument()
    })

    it('borrar funciona desde la lista (D10)', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()
      seriesMock.created[0]?.coordinateToPrice.mockImplementation(() => 45_000)
      openAlerts()
      addAlertFromChart()

      fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))

      expect(screen.getByTestId('alerts-empty')).toBeInTheDocument()
      expect(uiStorage.getItem('ui:alert-state:BTC/USDT:binance')).toContain('"alerts":[]')
    })
  })

  // T4 (alerts-background-plan): aceptación — con alertas activas el feed
  // sobrevive a la pestaña oculta y el mensaje del stream evalúa la alerta
  // (D1/D2); sin alertas el comportamiento es el actual (D1); al volver se
  // re-sincroniza sin llamadas de red (D3) y el coalescer se estira (D4).
  describe('alertas en segundo plano (T4)', () => {
    const LAST_TIME = 1_700_000_000_000 + 8 * 3_600_000

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.useRealTimers()
      Reflect.deleteProperty(document, 'visibilityState')
      Reflect.deleteProperty(document, 'hidden')
    })

    /** Oculta/muestra la pestaña como haría el navegador (D1/D3). */
    function setVisibility(state: 'visible' | 'hidden'): void {
      act(() => {
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
        Object.defineProperty(document, 'hidden', {
          value: state === 'hidden',
          configurable: true,
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }

    /** Monta App con Binance real (fetch + WS falsos) y captura el registry. */
    function renderLive() {
      const { factory, sockets } = fakeWebSocketFactory()
      const fetchImpl = vi.fn(async () => jsonResponse([kline(1_700_000_000_000)]))
      const provider = new BinanceProvider({
        fetch: fetchImpl as unknown as FetchLike,
        webSocket: factory,
      })
      renderApp(provider)
      return { sockets, fetchImpl }
    }

    /** Stub de `Notification` que registra los títulos enviados. */
    function stubNotification(): string[] {
      const sent: string[] = []
      vi.stubGlobal(
        'Notification',
        class {
          static permission = 'granted'
          static requestPermission = vi.fn()
          constructor(title: string) {
            sent.push(title)
          }
        },
      )
      return sent
    }

    /** Monta, siembra el chart y crea una alerta activa en 45 000. */
    async function renderWithAlert() {
      await seedCandles()
      const live = renderLive()
      await waitForChartData()
      seriesMock.created[0]?.coordinateToPrice.mockImplementation(() => 45_000)
      openAlerts()
      addAlertFromChart()
      return live
    }

    it('oculto y con una alerta activa, el mensaje del stream dispara (D1/D2)', async () => {
      const sent = stubNotification()
      const { sockets } = await renderWithAlert()

      setVisibility('hidden')

      // La alerta activa mantiene la suscripción viva con la pestaña oculta (D1).
      expect(sockets[0]?.closed).toBe(false)
      act(() => {
        sockets[0]?.message({
          e: 'kline',
          k: { t: LAST_TIME, o: '100', h: '110', l: '90', c: '50000', v: '42' },
        })
      })

      // Evaluación en el mensaje (D2): sin esperar al coalescer ni a timers.
      await waitFor(() => expect(sent).toHaveLength(1))
      expect(sent[0]).toContain('Alerta BTC/USDT')
      expect(screen.getByTestId('alert-triggered')).toBeInTheDocument()
    })

    it('oculto y sin alertas, el feed se cancela como hasta ahora (D1)', async () => {
      await seedCandles()
      const { sockets } = renderLive()
      await waitForChartData()
      expect(sockets).toHaveLength(1)

      setVisibility('hidden')

      await waitFor(() => expect(sockets[0]?.closed).toBe(true))
    })

    it('al volver a visible con el feed activo se re-sincroniza sin red (D3)', async () => {
      const { sockets, fetchImpl } = await renderWithAlert()

      setVisibility('hidden')
      expect(sockets[0]?.closed).toBe(false)
      const find = vi.spyOn(repository, 'find')
      fetchImpl.mockClear()

      setVisibility('visible')

      // `reload()` relee el repositorio (señal de re-sincronización)…
      await waitFor(() => expect(find).toHaveBeenCalled())
      // …y sin huecos no hay nada que pedir al exchange.
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('oculto con alertas, el coalescer guarda a 10 s y no a 1 s (D4)', async () => {
      const { sockets } = await renderWithAlert()
      const save = vi.spyOn(repository, 'save')

      vi.useFakeTimers()
      setVisibility('hidden')
      act(() => {
        sockets[0]?.message({
          e: 'kline',
          k: { t: LAST_TIME, o: '100', h: '101', l: '99', c: '101', v: '42' },
        })
      })

      await act(async () => {
        vi.advanceTimersByTime(9_999)
      })
      expect(save).not.toHaveBeenCalled()

      await act(async () => {
        vi.advanceTimersByTime(1)
      })
      expect(save).toHaveBeenCalledTimes(1)
    })
  })

  // Plan `candle-close-countdown-plan.md` (T3): el chip del cierre de vela
  // vive solo en la pestaña Gráfico (D5).
  describe('contador de cierre de vela (T3)', () => {
    it('la pestaña Gráfico muestra el contador junto al precio', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()
      seriesMock.created[0]?.priceToCoordinate.mockReturnValue(75)

      // El chip se recalcula con el tick de1 s (reloj real en este test).
      await waitFor(
        () =>
          expect(screen.getByTestId('candle-close-countdown')).toHaveTextContent(
            /^\d{1,2}:\d{2}(:\d{2})?$/,
          ),
        { timeout: 4000 },
      )
    })

    it('en la pestaña Replay no aparece (D5)', async () => {
      await seedCandles()
      renderApp()
      await waitForChartData()

      fireEvent.click(screen.getByRole('tab', { name: 'Replay' }))

      expect(screen.queryByTestId('candle-close-countdown')).not.toBeInTheDocument()
    })
  })
})
