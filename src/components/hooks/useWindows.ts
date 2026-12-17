import { useMemo } from 'react'
import type { TimeRange } from '@/api/marketDataProvider'
import type { MainViewId } from '@/components/atoms/MainTabs'
import {
  type ChartWindow,
  type WindowKind,
  useChartWindow,
} from '@/components/hooks/useChartWindow'
import type { MarketDataSource } from '@/components/hooks/useMarketData'

/** Una ventana por vista: la identidad se conserva mientras viva la app. */
export type Windows = Record<WindowKind, ChartWindow>

/**
 * Registry: crea una ventana por `WindowKind` compartiendo la fuente global
 * (instrumento/timeframe/settings) y el cursor de sesión activo. Cada ventana
 * siembra su **rango persistido del par activo** (plan `pair-chart-state-plan-
 * plan.md`, D7/D9 — ya no hace falta comprobar el par: la entrada es suya).
 * **Solo la ventana de la vista activa autofilla**: las ocultas piden datos al
 * abrir su pestaña (sin duplicar huecos con la activa en el arranque).
 */
export function useWindows(
  source: MarketDataSource,
  cursor: number | null,
  pairRanges: Partial<Record<WindowKind, TimeRange>>,
  view: MainViewId,
): Windows {
  const active = windowKindForView(view)
  const chart = useChartWindow('chart', source, cursor, pairRanges.chart, active === 'chart')
  const replay = useChartWindow('replay', source, cursor, pairRanges.replay, active === 'replay')
  const testforward = useChartWindow(
    'testforward',
    source,
    cursor,
    pairRanges.testforward,
    active === 'testforward',
  )

  return useMemo(() => ({ chart, replay, testforward }), [chart, replay, testforward])
}

/** La ventana que corresponde a una vista (sin necesitar las ventanas). */
export function windowKindForView(view: MainViewId): WindowKind {
  if (view === 'replay') return 'replay'
  if (view === 'testforward') return 'testforward'
  return 'chart'
}

/** La ventana de una pestaña: sin ventana propia (resultados/historial) → la del gráfico. */
export function windowForView(view: MainViewId, windows: Windows): ChartWindow {
  return windows[windowKindForView(view)]
}
