import { useCallback, useMemo, useState } from 'react'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import type { CandleRepository, CandleStoreId } from '@/storage/candleRepository'
import { loadCandleStore, saveCandleStore } from '@/storage/candleStoreChoice'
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
import { useWindows } from '@/components/hooks/useWindows'
import { browserStorage } from '@/components/utils/browserStorage'
import { loadChartUi } from '@/components/utils/chartUiStorage'

export interface AppProps {
  /** Los proveedores de velas tras el mismo contrato; cuál activo decide la UI. */
  repositories: Record<CandleStoreId, CandleRepository>
  provider: MarketDataProvider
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
 */
export function App({ repositories, provider, experiments, strategies, uiStorage }: AppProps) {
  // Resolución única del almacén de UI: `undefined` ⇒ localStorage del navegador,
  // `null` ⇒ la UI vive solo en memoria.
  const storage = useMemo(
    () => (uiStorage === undefined ? browserStorage() : uiStorage),
    [uiStorage],
  )
  /** Estado persistido del gráfico (plan T7): semilla de los hooks de arranque. */
  const [initial] = useState(() => loadChartUi(storage))
  /** Proveedor de velas activo (selector en Datos); la elección se persiste. */
  const [candleStore, setCandleStore] = useState<CandleStoreId>(() => loadCandleStore(storage))
  const repository = repositories[candleStore]
  const handleCandleStoreChange = useCallback(
    (next: CandleStoreId) => {
      setCandleStore(next)
      saveCandleStore(storage, next)
    },
    [storage],
  )

  const nav = useMainView(initial?.view)
  const data = useMarketData({ repository, provider, initial })
  const catalog = useStrategyCatalog({ strategies, onEditingOpened: nav.openChart })
  const store = useExperimentStore({ experiments })
  const sessions = useActiveSessions({ onSessionStarted: nav.openTestForward })
  const windows = useWindows(data.source, sessions.activeCursor, initial, nav.view)

  useChartUiPersistence({
    storage,
    pieces: {
      instrument: data.instrument,
      timeframe: data.timeframe,
      view: nav.view,
      indicators: data.settings,
      profiles: data.drawings.profiles,
      profileSettings: data.drawings.profileSettings,
      boxes: data.drawings.boxes,
      boxStyle: data.drawings.boxStyle,
      ranges: {
        chart: windows.chart.range,
        replay: windows.replay.range,
        testforward: windows.testforward.range,
      },
    },
  })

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
          data={data}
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
