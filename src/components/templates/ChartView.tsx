import { useSyncExternalStore } from 'react'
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
  drawing?: boolean
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  onDrawingChange?: (drawing: boolean) => void
  /** Cajas dibujadas sobre el chart + modo armado + selección. */
  boxes?: readonly ChartBox[]
  boxStyle?: BoxStyle
  boxTool?: boolean
  selectedBoxId?: string | null
  onBoxesChange?: (boxes: ChartBox[]) => void
  onBoxToolChange?: (armed: boolean) => void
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
  drawing,
  boxes,
  boxStyle,
  boxTool,
  selectedBoxId,
  onProfilesChange,
  onDrawingChange,
  onBoxesChange,
  onBoxToolChange,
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
          drawing={drawing}
          boxes={boxes}
          boxStyle={boxStyle}
          boxTool={boxTool}
          selectedBoxId={selectedBoxId}
          onProfilesChange={onProfilesChange}
          onDrawingChange={onDrawingChange}
          onBoxesChange={onBoxesChange}
          onBoxToolChange={onBoxToolChange}
          onSelectedBoxChange={onSelectedBoxChange}
          selectedProfileId={selectedProfileId}
          onSelectedProfileChange={onSelectedProfileChange}
        />
      )}
    </div>
  )
}
