import { useMemo } from 'react'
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
 * (instrumento/timeframe/settings) y el cursor de sesión activo.
 */
export function useWindows(source: MarketDataSource, cursor: number | null): Windows {
  const chart = useChartWindow('chart', source, cursor)
  const replay = useChartWindow('replay', source, cursor)
  const testforward = useChartWindow('testforward', source, cursor)

  return useMemo(() => ({ chart, replay, testforward }), [chart, replay, testforward])
}

/** La ventana de una pestaña: sin ventana propia (resultados/historial) → la del gráfico. */
export function windowForView(view: MainViewId, windows: Windows): ChartWindow {
  if (view === 'replay') return windows.replay
  if (view === 'testforward') return windows.testforward
  return windows.chart
}
