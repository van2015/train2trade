import type { TimeRange } from '@/api/marketDataProvider'
import type { ChartWindow, WindowKind } from '@/components/hooks/useChartWindow'
import type { Status } from '@/components/hooks/useMarketData'
import type { ChartLine } from '@/components/utils/indicatorLines'
import type { Candle } from '@/domain/candles/candle'

export interface WindowStubOptions {
  kind?: WindowKind
  range?: TimeRange
  candles?: readonly Candle[]
  lines?: readonly ChartLine[]
  busy?: boolean
  status?: Status
  setVisibleRange?: (range: TimeRange) => void
  reload?: () => Promise<void>
  refresh?: () => Promise<void>
}

/** Ventana inmutable para tests de componentes: snapshot estable, sin suscriptores. */
export function chartWindowStub(options: WindowStubOptions = {}): ChartWindow {
  const snapshot: ChartWindow = {
    kind: options.kind ?? 'chart',
    range: options.range ?? {},
    candles: options.candles ?? [],
    lines: options.lines ?? [],
    busy: options.busy ?? false,
    status: options.status ?? null,
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    setVisibleRange: options.setVisibleRange ?? (() => {}),
    reload: options.reload ?? (async () => {}),
    refresh: options.refresh ?? (async () => {}),
  }
  return snapshot
}
