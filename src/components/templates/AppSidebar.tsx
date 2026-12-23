import { useState, useSyncExternalStore } from 'react'
import { BacktestPanel } from '@/components/organisms/BacktestPanel'
import { CsvImportPanel } from '@/components/molecules/CsvImportPanel'
import { DataControls } from '@/components/molecules/DataControls'
import { IndicatorPanel } from '@/components/molecules/IndicatorPanel'
import { OptimizationPanel } from '@/components/organisms/OptimizationPanel'
import {
  isSidebarSectionId,
  SidebarSection,
  type SidebarSectionId,
} from '@/components/atoms/SidebarSection'
import { StrategyPanel } from '@/components/organisms/StrategyPanel'
import { StrategySelect } from '@/components/molecules/StrategySelect'
import { TestForwardPanel } from '@/components/organisms/TestForwardPanel'
import type { ActiveSessionsSlice } from '@/components/hooks/useActiveSessions'
import type { ExperimentStoreSlice } from '@/components/hooks/useExperimentStore'
import type { MainViewSlice } from '@/components/hooks/useMainView'
import type { MarketDataSlice } from '@/components/hooks/useMarketData'
import type { StrategyCatalogSlice } from '@/components/hooks/useStrategyCatalog'
import type { CandleStoreId } from '@/storage/candleRepository'
import type { ProviderId } from '@/domain/providers/providerId'
import { formatChartPrice, formatChartTime } from '@/components/utils/chartFormat'
import { type Windows, windowForView } from '@/components/hooks/useWindows'
import { browserStorage } from '@/components/utils/browserStorage'
import {
  loadOpenSection,
  loadSidebarCollapsed,
  saveOpenSection,
  saveSidebarCollapsed,
} from '@/storage/sidebarState'
import { Button } from '@/components/atoms/Button'
import { Hint } from '@/components/atoms/Hint'

export interface AppSidebarProps {
  uiStorage?: Storage | null
  data: MarketDataSlice
  windows: Windows
  catalog: StrategyCatalogSlice
  store: ExperimentStoreSlice
  nav: MainViewSlice
  sessions: ActiveSessionsSlice
  candleStore: CandleStoreId
  onCandleStoreChange: (store: CandleStoreId) => void
  provider: ProviderId
  onProviderChange: (provider: ProviderId) => void
  /** Key del proveedor activo y su guardado (plan `live-feed-plan.md`, D8). */
  apiKey: string
  onKeyChange: (key: string) => void
  /** El feed en vivo está emitiendo (pestaña Gráfico + página visible). */
  live: boolean
}

interface SectionShellProps {
  open: boolean
  onToggle: (id: SidebarSectionId) => void
}

function DataSection({
  data,
  fetching,
  candleStore,
  onCandleStoreChange,
  provider,
  onProviderChange,
  apiKey,
  onKeyChange,
  live,
  onRefresh,
  open,
  onToggle,
}: SectionShellProps & {
  data: MarketDataSlice
  fetching: boolean
  candleStore: CandleStoreId
  onCandleStoreChange: (store: CandleStoreId) => void
  provider: ProviderId
  onProviderChange: (provider: ProviderId) => void
  apiKey: string
  onKeyChange: (key: string) => void
  live: boolean
  /** Re-descarga forzada del rango de la ventana activa (plan force-refetch). */
  onRefresh: () => void
}) {
  return (
    <SidebarSection id="datos" title="Datos" open={open} onToggle={onToggle}>
      <DataControls
        instruments={data.instruments}
        catalog={data.catalog}
        instrument={data.instrument}
        timeframe={data.timeframe}
        provider={provider}
        busy={fetching}
        candleStore={candleStore}
        onProviderChange={onProviderChange}
        apiKey={apiKey}
        onKeyChange={onKeyChange}
        live={live}
        onInstrumentChange={data.onInstrumentChange}
        onTimeframeChange={data.onTimeframeChange}
        onCandleStoreChange={onCandleStoreChange}
        onFetch={data.onFetch}
        onRefresh={onRefresh}
      />

      <CsvImportPanel
        target={`${data.instrument} · ${data.timeframe}`}
        disabled={fetching}
        onImport={data.onImport}
        onError={data.onError}
      />

      <IndicatorPanel
        settings={data.settings}
        timeframe={data.timeframe}
        onChange={data.onSettingsChange}
        profiles={data.drawings.profiles}
        profileSettings={data.drawings.profileSettings}
        boxes={data.drawings.boxes}
        boxStyle={data.drawings.boxStyle}
        selectedBoxId={data.drawings.selectedBoxId}
        selectedProfileId={data.drawings.selectedProfileId}
        onProfilesChange={data.drawings.onProfilesChange}
        onProfileSettingsChange={data.drawings.onProfileSettingsChange}
        onBoxesChange={data.drawings.onBoxesChange}
        onBoxStyleChange={data.drawings.onBoxStyleChange}
        onSelectedBoxChange={data.drawings.onSelectedBoxChange}
      />
    </SidebarSection>
  )
}

/**
 * Alertas de precio del par activo (plan `price-alerts-plan.md`, D10): lista
 * con precio, estado (activa / disparada + hora) y sus acciones. El recuerdo de
 * crearlas vive en el hint de la lista vacía (el menú es del chart).
 */
function AlertsSection({ data, open, onToggle }: SectionShellProps & { data: MarketDataSlice }) {
  return (
    <SidebarSection id="alerts" title="Alertas" open={open} onToggle={onToggle}>
      {data.alerts.length === 0 ? (
        <Hint data-testid="alerts-empty">
          Sin alertas. Clic derecho sobre el chart para añadir una al precio del cursor.
        </Hint>
      ) : (
        <ul className="alert-list" data-testid="alert-list">
          {data.alerts.map((alert) => (
            <li key={alert.id} className="alert-list__item">
              <span className="alert-list__price">{formatChartPrice(alert.price)}</span>
              <span
                className={`alert-list__status alert-list__status--${alert.status}`}
                data-testid={`alert-${alert.status}`}
              >
                {alert.status === 'active'
                  ? '● activa'
                  : `✓ disparada ${formatChartTime(alert.triggeredAt ?? alert.createdAt)}`}
              </span>
              {alert.status === 'triggered' && (
                <Button onClick={() => data.onAlertRearm(alert.id)}>Rearmar</Button>
              )}
              <Button onClick={() => data.onAlertRemove(alert.id)}>Borrar</Button>
            </li>
          ))}
        </ul>
      )}
    </SidebarSection>
  )
}

function ExperimentsSection({
  data,
  catalog,
  store,
  nav,
  sessions,
  open,
  onToggle,
}: SectionShellProps & {
  data: MarketDataSlice
  catalog: StrategyCatalogSlice
  store: ExperimentStoreSlice
  nav: MainViewSlice
  sessions: ActiveSessionsSlice
}) {
  return (
    <SidebarSection id="experimentos" title="Experimentos" open={open} onToggle={onToggle}>
      <StrategySelect
        strategies={catalog.strategies}
        selectedId={catalog.selectedId}
        onChange={catalog.onSelectedChange}
      />

      <BacktestPanel
        candles={data.candles}
        timeframe={data.timeframe}
        instrument={data.instrument}
        strategy={catalog.selected}
        onExperiment={store.onExperiment}
        onResult={nav.onBacktestResult}
      />

      <TestForwardPanel
        candles={data.candles}
        timeframe={data.timeframe}
        strategy={catalog.selected}
        onStart={sessions.onTfStart}
      />

      <OptimizationPanel
        candles={data.candles}
        timeframe={data.timeframe}
        strategy={catalog.selected}
        onResult={nav.onOptimizationResult}
      />
    </SidebarSection>
  )
}

function StrategiesSection({
  data,
  catalog,
  open,
  onToggle,
}: SectionShellProps & { data: MarketDataSlice; catalog: StrategyCatalogSlice }) {
  return (
    <SidebarSection id="estrategias" title="Estrategias" open={open} onToggle={onToggle}>
      <StrategyPanel
        strategies={catalog.strategies}
        repository={catalog.repository}
        candles={data.candles}
        onChange={catalog.reload}
        onEditingChange={catalog.onEditingChange}
      />
    </SidebarSection>
  )
}

/** La sección abierta se persiste aquí: es un detalle de este contenedor, no de App. */
export function AppSidebar({
  uiStorage,
  data,
  windows,
  catalog,
  store,
  nav,
  sessions,
  candleStore,
  onCandleStoreChange,
  provider,
  onProviderChange,
  apiKey,
  onKeyChange,
  live,
}: AppSidebarProps) {
  const storage = uiStorage === undefined ? browserStorage() : uiStorage

  const [openSection, setOpenSection] = useState<SidebarSectionId | null>(() => {
    const stored = loadOpenSection(storage)
    return isSidebarSectionId(stored) ? stored : 'datos'
  })
  /** Colapso total del sidebar (más espacio para el chart); el contenido se
   *  oculta con CSS —sin desmontar— para que secciones y formularios sobrevivan. */
  const [collapsed, setCollapsed] = useState(() => loadSidebarCollapsed(storage))

  const handleToggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    saveSidebarCollapsed(storage, next)
  }

  // Último mensaje de datos + estado de la ventana de la pestaña activa.
  const activeWindow = windowForView(nav.view, windows)
  const win = useSyncExternalStore(activeWindow.subscribe, activeWindow.getSnapshot)
  const message = data.status ?? win.status
  const retryable = win.status?.kind === 'error'
  const fetching = data.busy || win.busy

  const handleToggleSection = (id: SidebarSectionId) => {
    const next = openSection === id ? null : id
    setOpenSection(next)
    saveOpenSection(storage, next)
  }

  return (
    <aside className={collapsed ? 'app__sidebar app__sidebar--collapsed' : 'app__sidebar'}>
      <button
        type="button"
        className="app__sidebar-toggle"
        data-testid="sidebar-toggle"
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Expandir panel lateral' : 'Colapsar panel lateral'}
        title={collapsed ? 'Expandir el panel' : 'Colapsar el panel'}
        onClick={handleToggleCollapsed}
      >
        {collapsed ? '›' : '‹'}
      </button>
      {/* `hidden` (display:none) sin desmontar: secciones, formularios y
          sesiones sobreviven al colapso (mismo patrón que las secciones). */}
      <div className="app__sidebar-content" hidden={collapsed}>
        {catalog.corrupted.length > 0 && (
          <div className="storage-warning" role="alert" data-testid="storage-warning">
            <span>
              {catalog.corrupted.length === 1
                ? '1 estrategia ignorada'
                : `${catalog.corrupted.length} estrategias ignoradas`}{' '}
              (datos corruptos en el almacenamiento)
            </span>
            <Button onClick={catalog.onRepair}>Reparar</Button>
          </div>
        )}

        <DataSection
          data={data}
          fetching={fetching}
          candleStore={candleStore}
          onCandleStoreChange={onCandleStoreChange}
          provider={provider}
          onProviderChange={onProviderChange}
          apiKey={apiKey}
          onKeyChange={onKeyChange}
          live={live}
          onRefresh={activeWindow.refresh}
          open={openSection === 'datos'}
          onToggle={handleToggleSection}
        />

        <AlertsSection data={data} open={openSection === 'alerts'} onToggle={handleToggleSection} />

        <ExperimentsSection
          data={data}
          catalog={catalog}
          store={store}
          nav={nav}
          sessions={sessions}
          open={openSection === 'experimentos'}
          onToggle={handleToggleSection}
        />

        <StrategiesSection
          data={data}
          catalog={catalog}
          open={openSection === 'estrategias'}
          onToggle={handleToggleSection}
        />

        {message !== null && (
          <p className={`status status--${message.kind}`} role="status" data-testid="status">
            {message.text}
            {retryable && <Button onClick={() => void win.reload()}>Reintentar</Button>}
          </p>
        )}
      </div>
    </aside>
  )
}
