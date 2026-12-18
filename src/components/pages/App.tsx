import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import type { ProviderId, ProviderKeys } from '@/domain/providers/providerId'
import type { CandleRepository, CandleStoreId } from '@/storage/candleRepository'
import { loadCandleStore, saveCandleStore } from '@/storage/candleStoreChoice'
import { loadProviderChoice, saveProviderChoice } from '@/storage/providerChoice'
import { loadProviderKeys, saveProviderKeys } from '@/storage/providerKeys'
import type { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'
import { ExperimentRepository } from '@/storage/experimentRepository'
import { StrategyRepository } from '@/storage/strategyRepository'
import { AppSidebar } from '@/components/templates/AppSidebar'
import { MainArea } from '@/components/templates/MainArea'
import { useActiveSessions } from '@/components/hooks/useActiveSessions'
import { useChartUiPersistence } from '@/components/hooks/useChartUiPersistence'
import { useExperimentStore } from '@/components/hooks/useExperimentStore'
import { useMainView } from '@/components/hooks/useMainView'
import { useMarketData } from '@/components/hooks/useMarketData'
import { useStrategyCatalog } from '@/components/hooks/useStrategyCatalog'
import { useWindows, windowForView } from '@/components/hooks/useWindows'
import { browserStorage } from '@/components/utils/browserStorage'
import { loadPairChartUi, loadSessionChartUi } from '@/components/utils/chartUiStorage'
import { Instrument } from '@/domain/instruments/instrument'

export interface AppProps {
  /**
   * Constructor del registro de proveedores con las keys del usuario (plan
   * `live-feed-plan.md`, D7): cambiar una key reconstruye las instancias y el
   * feed se re-suscribe. Cuál activo decide la UI (selector en Datos).
   */
  createProviders: (keys: ProviderKeys) => Record<ProviderId, MarketDataProvider>
  /** Los dos almacenes de velas tras el mismo contrato; cuál activo decide la UI. */
  repositories: Record<CandleStoreId, CandleRepository>
  /** Catálogo de activos persistido (siempre IndexedDB, D3). */
  catalogRepository: InstrumentCatalogRepository
  experiments: ExperimentRepository
  strategies: StrategyRepository
  /** Por defecto, localStorage; `null` → la UI vive solo en memoria. */
  uiStorage?: Storage | null
}

/**
 * Raíz de composición: solo conoce los dos contenedores (`templates/`), las
 * rebanadas de estado de los hooks y el registry de ventanas (una por vista de
 * gráfico). La coordinación entre regiones es composición de callbacks: abrir
 * el editor → pestaña Gráfico; iniciar test-forward → corta el replay y abre
 * su pestaña.
 *
 * Es el punto único por donde pasan los **cambios de par y de proveedor**
 * (plan `pair-chart-state-plan.md`, D6): antes de cada uno hace `flush()` del
 * escritor — así el último cambio del par anterior (<300 ms) se persiste en su
 * clave— y después el efecto de hidratación (D5) carga el contenido del
 * destino.
 */
export function App({
  createProviders,
  repositories,
  catalogRepository,
  experiments,
  strategies,
  uiStorage,
}: AppProps) {
  // Resolución única del almacén de UI: `undefined` ⇒ localStorage del navegador,
  // `null` ⇒ la UI vive solo en memoria.
  const storage = useMemo(
    () => (uiStorage === undefined ? browserStorage() : uiStorage),
    [uiStorage],
  )
  /** Sesión persistida (par/pestaña/perfiles/estilo): semilla de los hooks (D9). */
  const [session] = useState(() => loadSessionChartUi(storage))
  /** Almacén de velas activo (selector en Datos); la elección se persiste. */
  const [candleStore, setCandleStore] = useState<CandleStoreId>(() => loadCandleStore(storage))
  /** Proveedor de datos activo (selector en Datos); la elección se persiste. */
  const [providerId, setProviderId] = useState<ProviderId>(() => loadProviderChoice(storage))
  /**
   * Contenido del par del arranque: `ui:pair-state:{par}:{proveedor}` del par
   * restaurado por la sesión —o del par por defecto si no hay sesión (D9)—.
   * Solo en el montaje — los cambios posteriores los hidrata el efecto de abajo.
   */
  const [pairInitial] = useState(() => {
    try {
      const instrument =
        session === null ? Instrument.of('BTC', 'USDT') : Instrument.from(session.instrument)
      return loadPairChartUi(storage, instrument, providerId)
    } catch {
      return null
    }
  })
  /** API keys del usuario por proveedor (plan `live-feed-plan.md`, D8). */
  const [keys, setKeys] = useState<ProviderKeys>(() => loadProviderKeys(storage))
  const handleCandleStoreChange = useCallback(
    (next: CandleStoreId) => {
      setCandleStore(next)
      saveCandleStore(storage, next)
    },
    [storage],
  )
  /** Guarda (o borra, con `''`) la key del proveedor activo y reconstruye. */
  const handleKeyChange = useCallback(
    (key: string) => {
      setKeys((previous) => {
        const next: ProviderKeys = { ...previous }
        if (key === '') delete next[providerId]
        else next[providerId] = key
        saveProviderKeys(storage, next)
        return next
      })
    },
    [providerId, storage],
  )

  // Instancias del registro con las keys vigentes (D7): cambiar la key las
  // reconstruye y el feed se re-suscribe con el nuevo `provider`.
  const providers = useMemo(() => createProviders(keys), [createProviders, keys])
  const provider = providers[providerId]
  // Vista de velas acotada al proveedor activo (D8): identidad estable por
  // `[candleStore, providerId]` — el guard de `useMarketData` la compara.
  const repository = useMemo(
    () => repositories[candleStore].forProvider(providerId),
    [repositories, candleStore, providerId],
  )

  // Pestaña Gráfico activa y página visible (D5): solo así emite el feed.
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const onChange = () => setPageVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])

  const nav = useMainView(session?.view)
  const liveEnabled = nav.view === 'chart' && pageVisible
  const data = useMarketData({
    repository,
    provider,
    catalogRepository,
    alertStorage: storage,
    liveEnabled,
    initial: session,
    pairInitial,
  })
  const catalog = useStrategyCatalog({ strategies, onEditingOpened: nav.openChart })
  const store = useExperimentStore({ experiments })
  const sessions = useActiveSessions({ onSessionStarted: nav.openTestForward })
  const windows = useWindows(
    data.source,
    sessions.activeCursor,
    pairInitial?.ranges ?? {},
    nav.view,
  )

  /**
   * Re-sincronización al volver de estar oculto (plan
   * `alerts-background-plan.md`, D3): con el feed activo, la pestaña pudo
   * ser congelada por el navegador y dejar un hueco en la serie — `reload()`
   * relee y rellena con el planificador (**0 llamadas si no falta nada**).
   * Los refs se actualizan en el render (patrón del escritor) para que el
   * listener no dependa de identidades nuevas; el effect solo actúa en la
   * transición oculto → visible (en el montaje `prev` ya es el valor actual).
   */
  const feedActiveRef = useRef(false)
  feedActiveRef.current = liveEnabled || data.alerts.some((alert) => alert.status === 'active')
  const windowsRef = useRef(windows)
  windowsRef.current = windows
  const viewRef = useRef(nav.view)
  viewRef.current = nav.view
  const prevVisibleRef = useRef(pageVisible)
  useEffect(() => {
    const becameVisible = !prevVisibleRef.current && pageVisible
    prevVisibleRef.current = pageVisible
    if (!becameVisible || !feedActiveRef.current) return
    const activeWindow = windowForView(viewRef.current, windowsRef.current)
    void activeWindow.reload()
  }, [pageVisible])

  const { flush } = useChartUiPersistence({
    storage,
    pieces: {
      instrument: data.instrument,
      timeframe: data.timeframe,
      view: nav.view,
      profiles: data.drawings.profiles,
      profileSettings: data.drawings.profileSettings,
      boxStyle: data.drawings.boxStyle,
      providerId,
      indicators: data.settings,
      boxes: data.drawings.boxes,
      ranges: {
        chart: windows.chart.range,
        replay: windows.replay.range,
        testforward: windows.testforward.range,
      },
    },
  })

  // Cambio de proveedor: mismo flujo que el de par (la clave de contenido
  // cambia) — flush del estado anterior antes del setState (D6).
  const handleProviderChange = useCallback(
    (next: ProviderId) => {
      flush()
      setProviderId(next)
      saveProviderChoice(storage, next)
    },
    [flush, storage],
  )

  // Cambio de instrumento: flush antes de sustituir el estado en memoria (D6).
  const handleInstrumentChange = useCallback(
    (next: Instrument) => {
      flush()
      data.onInstrumentChange(next)
    },
    [flush, data],
  )

  /**
   * Hidratación del contenido al cambiar de par o proveedor (D5): lee la
   * entrada del destino y la aplica — indicadores/cajas vía `onPairChange` y
   * rangos vía `setVisibleRange` (que además pide las velas del rango, D7).
   * El arranque va por `pairInitial`; el par se guarda en un ref para que un
   * segundo effect (StrictMode) no re-aplique el mismo contenido.
   */
  const lastPairRef = useRef(`${data.instrument}:${providerId}`)
  useEffect(() => {
    const current = `${data.instrument}:${providerId}`
    if (lastPairRef.current === current) return
    lastPairRef.current = current
    const state = loadPairChartUi(storage, data.instrument, providerId)
    data.onPairChange(state)
    windows.chart.setVisibleRange(state?.ranges.chart ?? {})
    windows.replay.setVisibleRange(state?.ranges.replay ?? {})
    windows.testforward.setVisibleRange(state?.ranges.testforward ?? {})
    // Deps solo del par: `onPairChange`, `setVisibleRange` y `storage` tienen
    // identidad estable (los stores de ventana sobreviven a los re-renders).
  }, [data.instrument, providerId])

  /** Slice con el cambio de instrumento interceptado (flush, D6). */
  const dataWithFlush = { ...data, onInstrumentChange: handleInstrumentChange }

  return (
    <div className="app">
      <header className="app__header">
        <h1 className="app__title">train2trade</h1>
        <p className="app__subtitle">Laboratorio de estrategias · Fase 6</p>
      </header>

      <div className="app__body">
        <AppSidebar
          uiStorage={storage}
          candleStore={candleStore}
          onCandleStoreChange={handleCandleStoreChange}
          provider={providerId}
          onProviderChange={handleProviderChange}
          apiKey={keys[providerId] ?? ''}
          onKeyChange={handleKeyChange}
          live={liveEnabled && provider.streamCandles !== undefined}
          data={dataWithFlush}
          windows={windows}
          catalog={catalog}
          store={store}
          nav={nav}
          sessions={sessions}
        />
        <MainArea
          data={data}
          windows={windows}
          catalog={catalog}
          store={store}
          nav={nav}
          sessions={sessions}
        />
      </div>
    </div>
  )
}
