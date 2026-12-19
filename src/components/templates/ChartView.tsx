import { useSyncExternalStore } from 'react'
import { CandleChart } from '@/components/organisms/CandleChart'
import { StrategyPreviewChart } from '@/components/organisms/StrategyPreviewChart'
import type { ChartWindow } from '@/components/hooks/useChartWindow'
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
}

/**
 * Pestaña Gráfico (plan strategy-preview, ampliación): con el editor de
 * estrategias abierto muestra el preview en lugar del chart normal — se
 * sustituyen, nunca conviven dos instancias de lightweight-charts.
 */
export function ChartView({
  active,
  window: store,
  editingSpec,
  drawings,
  alerts,
  onAlertAdd,
  timeframe,
}: ChartViewProps) {
  const win = useSyncExternalStore(store.subscribe, store.getSnapshot)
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
        />
      )}
    </div>
  )
}
