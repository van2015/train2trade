import { CandleChart } from '@/components/organisms/CandleChart'
import { ReplayPanel } from '@/components/organisms/ReplayPanel'
import type { ChartWindow } from '@/components/hooks/useChartWindow'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import type { StrategySpec } from '@/domain/strategies/spec'

export interface ReplayViewProps {
  active: boolean
  /** Ventana de la pestaña Replay: el chart pinta sus velas (recortadas al cursor). */
  window: ChartWindow
  /** Velas completas: el panel las reproduce desde el principio. */
  candles: readonly Candle[]
  timeframe: Timeframe
  strategy: StrategySpec | null
  onProgress: (cursor: number | null) => void
}

/**
 * Pestaña Replay: siempre montada (oculta fuera de su pestaña) para no perder
 * la sesión; el gráfico solo se monta mientras la pestaña está activa (evita
 * dos instancias de lightweight-charts).
 */
export function ReplayView({
  active,
  window: store,
  candles,
  timeframe,
  strategy,
  onProgress,
}: ReplayViewProps) {
  return (
    <div
      className="app__view app__view--replay"
      id={active ? 'main-view' : 'replay-view'}
      role="tabpanel"
      aria-labelledby="main-tab-replay"
      hidden={!active}
    >
      <ReplayPanel
        candles={candles}
        timeframe={timeframe}
        strategy={strategy}
        onProgress={onProgress}
      />
      {active && <CandleChart window={store} />}
    </div>
  )
}
