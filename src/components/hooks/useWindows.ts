import { useMemo } from 'react'
import type { MainViewId } from '@/components/atoms/MainTabs'
import {
  type ChartWindow,
  type WindowKind,
  useChartWindow,
} from '@/components/hooks/useChartWindow'
import type { MarketDataSource } from '@/components/hooks/useMarketData'
import type { StoredChartUi } from '@/components/utils/chartUiStorage'

/** Una ventana por vista: la identidad se conserva mientras viva la app. */
export type Windows = Record<WindowKind, ChartWindow>

/**
 * Registry: crea una ventana por `WindowKind` compartiendo la fuente global
 * (instrumento/timeframe/settings) y el cursor de sesión activo. Cada ventana
 * siembra su rango persistido si el par coincide (D6). **Solo la ventana de la
 * vista activa autofilla**: las ocultas piden datos al abrir su pestaña (sin
 * duplicar huecos con la activa en el arranque).
 */
export function useWindows(
  source: MarketDataSource,
  cursor: number | null,
  initial: StoredChartUi | null | undefined,
  view: MainViewId,
): Windows {
  const active = windowKindForView(view)
  const chart = useChartWindow('chart', source, cursor, initial, active === 'chart')
  const replay = useChartWindow('replay', source, cursor, initial, active === 'replay')
  const testforward = useChartWindow(
    'testforward',
    source,
    cursor,
    initial,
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
