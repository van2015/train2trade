import { useSyncExternalStore } from 'react'
import { CandleChart } from '@/components/organisms/CandleChart'
import { StrategyPreviewChart } from '@/components/organisms/StrategyPreviewChart'
import type { ChartWindow } from '@/components/hooks/useChartWindow'
import { useProfileSeries, type ProfileSeriesSource } from '@/components/hooks/useProfileSeries'
import type { DrawingsState } from '@/components/utils/drawings'
import type { PriceAlert } from '@/domain/alerts/priceAlert'
import type { Timeframe } from '@/domain/candles/timeframe'
import type { StrategySpec } from '@/domain/strategies/spec'

export interface ChartViewProps {
  active: boolean
  /** Ventana de la pestaña Gráfico: viewport persistente y velas/líneas expuestos. */
  window: ChartWindow
  editingSpec: StrategySpec | null
  /** Dibujos de la pestaña Gráfico (el sidebar los arma, el chart los dibuja). */
  drawings?: Partial<DrawingsState>
  /** Alertas de precio y su callback de creación (plan `price-alerts-plan.md`). */
  alerts?: readonly PriceAlert[]
  onAlertAdd?: (price: number) => void
  /** Timeframe del par: habilita el contador de cierre en el chart (D5). */
  timeframe?: Timeframe
  /**
   * Fuente de datos del par: de ella salen las **series finas** de los perfiles
   * FRVP (plan `frvp-lower-timeframe-plan.md`, D8) — instrumento, repositorio y
   * proveedor; el resto de la ventana es independiente.
   */
  source: ProfileSeriesSource
}

/**
 * Pestaña Gráfico (plan strategy-preview, ampliación): con el editor de
 * estrategias abierto muestra el preview en lugar del chart normal — se
 * sustituyen, nunca conviven dos instancias de lightweight-charts.
 *
 * El hook de series de perfiles corre **siempre** (reglas de hooks) pero solo
 * está `enabled` en la pestaña Gráfico activa, sin editor abierto y con
 * perfiles dibujados (D8).
 */
export function ChartView({
  active,
  window: store,
  editingSpec,
  drawings,
  alerts,
  onAlertAdd,
  timeframe,
  source,
}: ChartViewProps) {
  const win = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const profiles = drawings?.profiles ?? []
  const profileSeries = useProfileSeries({
    source,
    profiles,
    exposed: win.candles,
    enabled: active && editingSpec === null && profiles.length > 0,
  })
  if (!active) return null

  return (
    <div className="app__view" id="main-view" role="tabpanel" aria-labelledby="main-tab-chart">
      {editingSpec !== null ? (
        <StrategyPreviewChart candles={win.candles} spec={editingSpec} />
      ) : (
        <CandleChart
          window={store}
          drawings={drawings}
          alerts={alerts}
          onAlertAdd={onAlertAdd}
          timeframe={timeframe}
          profileSeries={profileSeries}
        />
      )}
    </div>
  )
}
