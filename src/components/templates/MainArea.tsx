import { useSyncExternalStore } from 'react'
import { BacktestResults } from '@/components/organisms/BacktestResults'
import { ExperimentHistoryPanel } from '@/components/organisms/ExperimentHistoryPanel'
import { MainTabs, type MainViewId } from '@/components/atoms/MainTabs'
import { OptimizationResults } from '@/components/organisms/OptimizationResults'
import type { ActiveSessionsSlice } from '@/components/hooks/useActiveSessions'
import type { ExperimentStoreSlice } from '@/components/hooks/useExperimentStore'
import type { MainViewSlice } from '@/components/hooks/useMainView'
import type { MarketDataSlice } from '@/components/hooks/useMarketData'
import type { StrategyCatalogSlice } from '@/components/hooks/useStrategyCatalog'
import { type Windows, windowForView } from '@/components/hooks/useWindows'
import { ChartView } from './ChartView'
import { ReplayView } from './ReplayView'
import { TestForwardView } from './TestForwardView'

export interface MainAreaProps {
  data: MarketDataSlice
  windows: Windows
  catalog: StrategyCatalogSlice
  store: ExperimentStoreSlice
  nav: MainViewSlice
  sessions: ActiveSessionsSlice
}

export function MainArea({ data, windows, catalog, store, nav, sessions }: MainAreaProps) {
  const { instrument, timeframe, candles } = data

  // La ventana de la pestaña activa decide qué ve cada vista (recorte anti-futuro, §7B/§2.3).
  const activeWindow = windowForView(nav.view, windows)
  const active = useSyncExternalStore(activeWindow.subscribe, activeWindow.getSnapshot)

  const range =
    candles.length === 0
      ? 'sin datos'
      : sessions.activeCursor === null
        ? `${active.candles.length} velas`
        : `${active.candles.length}/${candles.length} velas`

  const results: Partial<Record<MainViewId, boolean>> = {
    backtest: nav.lastExperiment !== null,
    testforward: sessions.hasTestForward,
    optimization: nav.lastOptimization !== null,
  }

  return (
    <main className="app__main">
      <div className="app__chart-header">
        <MainTabs active={nav.view} onChange={nav.onChange} results={results} />
        <div className="app__chart-meta">
          <span className="app__chart-instrument" data-testid="chart-instrument">
            {instrument.toString()} · {timeframe.toString()}
          </span>
          <span className="app__chart-range">{range}</span>
        </div>
      </div>

      <ChartView
        active={nav.view === 'chart'}
        window={windows.chart}
        editingSpec={catalog.editingSpec}
        profiles={data.profiles}
        profileSettings={data.profileSettings}
        drawing={data.drawing}
        boxes={data.boxes}
        boxStyle={data.boxStyle}
        boxTool={data.boxTool}
        selectedBoxId={data.selectedBoxId}
        selectedProfileId={data.selectedProfileId}
        onProfilesChange={data.onProfilesChange}
        onDrawingChange={data.onDrawingChange}
        onBoxesChange={data.onBoxesChange}
        onBoxToolChange={data.onBoxToolChange}
        onSelectedBoxChange={data.onSelectedBoxChange}
        onSelectedProfileChange={data.onSelectedProfileChange}
      />

      {nav.view === 'backtest' && (
        <div
          className="app__view app__view--results"
          id="main-view"
          role="tabpanel"
          aria-labelledby="main-tab-backtest"
        >
          <BacktestResults experiment={nav.lastExperiment} />
        </div>
      )}

      <ReplayView
        active={nav.view === 'replay'}
        window={windows.replay}
        candles={candles}
        timeframe={timeframe}
        strategy={catalog.selected}
        onProgress={sessions.onReplayProgress}
      />

      <TestForwardView
        active={nav.view === 'testforward'}
        window={windows.testforward}
        session={sessions.tfSession}
        candles={candles}
        onProgress={sessions.onTfProgress}
      />

      {nav.view === 'optimization' && (
        <div
          className="app__view app__view--results"
          id="main-view"
          role="tabpanel"
          aria-labelledby="main-tab-optimization"
        >
          <OptimizationResults view={nav.lastOptimization} />
        </div>
      )}

      {/* Historial: siempre montado (oculto fuera de su pestaña) para
          conservar la selección de comparación entre visitas. */}
      <div
        className="app__view app__view--results"
        id={nav.view === 'history' ? 'main-view' : 'history-view'}
        role="tabpanel"
        aria-labelledby="main-tab-history"
        hidden={nav.view !== 'history'}
      >
        <ExperimentHistoryPanel
          snapshots={store.snapshots}
          onRemove={store.onRemove}
          onClear={store.onClear}
        />
      </div>
    </main>
  )
}
