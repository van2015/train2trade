import type { BoxStyle, ChartBox } from '@/components/utils/boxDrawing'
import type { DrawingTool } from '@/components/utils/drawingTool'
import type { VolumeProfileSettings, VolumeProfileSpec } from '@/components/utils/volumeProfileData'

/**
 * Estado + callbacks de los dibujos sobre el gráfico (perfiles FRVP, cajas y
 * herramienta armada): **una sola forma** para todo el camino `App → MainArea →
 * ChartView → CandleChart`, en lugar de trece props sueltas por nivel.
 *
 * Lo ofrece `MarketDataSlice.drawings` (el sidebar y la persistencia lo leen) y
 * lo consumen la pestaña Gráfico y el chart, que lo recibe como `Partial` y le
 * aplica sus defaults.
 */
export interface DrawingsState {
  /** Perfiles FRVP dibujados (rangos temporales sobre las velas). */
  profiles: readonly VolumeProfileSpec[]
  /** Ajustes globales del FRVP (filas, modo, value area, estilo). */
  profileSettings: VolumeProfileSettings
  /** Herramienta de dibujo armada en la toolbar (D6); `null` = solo seleccionar. */
  tool: DrawingTool | null
  /** Cajas dibujadas sobre el chart (capa superior). */
  boxes: readonly ChartBox[]
  /** Estilo por defecto de las cajas nuevas (cada caja ya colocada lleva el suyo). */
  boxStyle: BoxStyle
  /** Caja seleccionada: se marca con un marco de acento. */
  selectedBoxId: string | null
  /** Perfil seleccionado: muestra sus tiradores de extremo. */
  selectedProfileId: string | null
  onProfilesChange: (profiles: VolumeProfileSpec[]) => void
  onProfileSettingsChange: (settings: VolumeProfileSettings) => void
  onToolChange: (tool: DrawingTool | null) => void
  onBoxesChange: (boxes: ChartBox[]) => void
  onBoxStyleChange: (style: BoxStyle) => void
  onSelectedBoxChange: (id: string | null) => void
  onSelectedProfileChange: (id: string | null) => void
}

/** Campos de valor que los handlers del puntero leen ya resueltos. */
export type DrawingValueKey =
  'profiles' | 'tool' | 'boxes' | 'boxStyle' | 'selectedBoxId' | 'selectedProfileId'

/** Callbacks que los handlers del puntero pueden disparar. */
export type DrawingCallbackKey =
  | 'onProfilesChange'
  | 'onToolChange'
  | 'onBoxesChange'
  | 'onSelectedBoxChange'
  | 'onSelectedProfileChange'

/**
 * Lo que leen los handlers del puntero (`drawPointer`): sus valores ya
 * resueltos y, como lectura opcional, los callbacks — el chart los registra
 * una vez y en un render de prueba pueden no venir.
 */
export type DrawPointerProps = Required<Pick<DrawingsState, DrawingValueKey>> &
  Partial<Pick<DrawingsState, DrawingCallbackKey>>
