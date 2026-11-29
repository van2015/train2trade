import { useSyncExternalStore } from 'react'
import type { DrawingTool } from '@/components/utils/drawingTool'
import { CandleChart } from '@/components/organisms/CandleChart'
import { StrategyPreviewChart } from '@/components/organisms/StrategyPreviewChart'
import type { ChartWindow } from '@/components/hooks/useChartWindow'
import type { VolumeProfileSettings, VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import type { BoxStyle, ChartBox } from '@/components/utils/boxDrawing'
import type { StrategySpec } from '@/domain/strategies/spec'

export interface ChartViewProps {
  active: boolean
  /** Ventana de la pestaña Gráfico: viewport persistente y velas/líneas expuestos. */
  window: ChartWindow
  editingSpec: StrategySpec | null
  /** Perfiles FRVP de la pestaña Gráfico (el sidebar los arma, el chart los dibuja). */
  profiles?: readonly VolumeProfileSpec[]
  profileSettings?: VolumeProfileSettings
  /** Herramienta de dibujo armada en la toolbar (D6) + su callback. */
  tool?: DrawingTool | null
  onToolChange?: (tool: DrawingTool | null) => void
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  /** Cajas dibujadas sobre el chart + selección. */
  boxes?: readonly ChartBox[]
  boxStyle?: BoxStyle
  selectedBoxId?: string | null
  onBoxesChange?: (boxes: ChartBox[]) => void
  onSelectedBoxChange?: (id: string | null) => void
  /** Perfil seleccionado en el gráfico (tiradores de extremo) + su callback. */
  selectedProfileId?: string | null
  onSelectedProfileChange?: (id: string | null) => void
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
  profiles,
  profileSettings,
  tool,
  boxes,
  boxStyle,
  selectedBoxId,
  onProfilesChange,
  onToolChange,
  onBoxesChange,
  onSelectedBoxChange,
  selectedProfileId,
  onSelectedProfileChange,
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
          profiles={profiles}
          profileSettings={profileSettings}
          tool={tool}
          onToolChange={onToolChange}
          boxes={boxes}
          boxStyle={boxStyle}
          selectedBoxId={selectedBoxId}
          onProfilesChange={onProfilesChange}
          onBoxesChange={onBoxesChange}
          onSelectedBoxChange={onSelectedBoxChange}
          selectedProfileId={selectedProfileId}
          onSelectedProfileChange={onSelectedProfileChange}
        />
      )}
    </div>
  )
}
