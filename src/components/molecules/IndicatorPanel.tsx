import {
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import { DEFAULT_BOX_STYLE, type BoxStyle, type ChartBox } from '@/components/utils/boxDrawing'
import { type IndicatorSettings, type IndicatorToggle } from '@/components/utils/chartData'
import { clampInt } from '@/components/utils/numberInput'
import { BoxPanel } from '@/components/molecules/BoxPanel'
import { ProfileSettingsPanel } from '@/components/molecules/ProfileSettingsPanel'

export interface IndicatorPanelProps {
  settings: IndicatorSettings
  onChange: (settings: IndicatorSettings) => void
  /** Perfiles FRVP dibujados (sección nueva; ausente → solo los 4 indicadores). */
  profiles?: readonly VolumeProfileSpec[]
  profileSettings?: VolumeProfileSettings
  /** Modo "añadir rango" armado. */
  drawing?: boolean
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  onProfileSettingsChange?: (settings: VolumeProfileSettings) => void
  onDrawingChange?: (drawing: boolean) => void
  /** Cajas dibujadas sobre el chart. */
  boxes?: readonly ChartBox[]
  /** Estilo por defecto de las cajas nuevas. */
  boxStyle?: BoxStyle
  /** Modo "añadir caja" armado. */
  boxTool?: boolean
  /** Caja seleccionada: sus controles de estilo mandan sobre ella. */
  selectedBoxId?: string | null
  /** Perfil seleccionado en el gráfico (se resalta en la lista). */
  selectedProfileId?: string | null
  onBoxesChange?: (boxes: ChartBox[]) => void
  onBoxStyleChange?: (style: BoxStyle) => void
  onBoxToolChange?: (armed: boolean) => void
  onSelectedBoxChange?: (id: string | null) => void
}

interface IndicatorRow {
  key: keyof IndicatorSettings
  label: string
  hint: string
}

const ROWS: readonly IndicatorRow[] = [
  { key: 'sma', label: 'SMA', hint: 'Media móvil simple' },
  { key: 'ema', label: 'EMA', hint: 'Media móvil exponencial' },
  { key: 'rsi', label: 'RSI', hint: 'Índice de fuerza relativa (panel inferior)' },
  { key: 'lowestLow', label: 'Mínimo', hint: 'Mínimo de las últimas velas (lowest low)' },
]

/** Periodo de indicador: entero ≥ 1, sin tope. */
function clampPeriod(raw: string): number | null {
  return clampInt(raw, 1, Number.MAX_SAFE_INTEGER)
}

/**
 * Activación y configuración de indicadores. Los periodos se validan aquí
 * (entero >= 1) para que `buildLines` nunca reciba un valor inválido; lo
 * mismo con los ajustes del Fixed Range Volume Profile (filas, value area…).
 */
export function IndicatorPanel({
  settings,
  onChange,
  profiles = [],
  profileSettings = DEFAULT_VOLUME_PROFILE_SETTINGS,
  drawing = false,
  boxes = [],
  boxStyle = DEFAULT_BOX_STYLE,
  boxTool = false,
  selectedBoxId = null,
  selectedProfileId = null,
  onProfilesChange,
  onProfileSettingsChange,
  onDrawingChange,
  onBoxesChange,
  onBoxStyleChange,
  onBoxToolChange,
  onSelectedBoxChange,
}: IndicatorPanelProps) {
  const update = (key: keyof IndicatorSettings, patch: Partial<IndicatorToggle>) => {
    onChange({ ...settings, [key]: { ...settings[key], ...patch } })
  }

  return (
    <section className="indicator-panel" aria-label="Indicadores">
      <h2 className="panel-title">Indicadores</h2>
      {ROWS.map((row) => {
        const toggle = settings[row.key]
        return (
          <div className="indicator-row" key={row.key}>
            <label className="indicator-row__label">
              <input
                type="checkbox"
                checked={toggle.enabled}
                onChange={(event) => update(row.key, { enabled: event.target.checked })}
              />
              <span className="indicator-row__name">{row.label}</span>
              <span className="indicator-row__hint">{row.hint}</span>
            </label>
            <label className="indicator-row__period">
              <span className="sr-only">Periodo de {row.label}</span>
              <input
                type="number"
                min={1}
                step={1}
                value={toggle.period}
                disabled={!toggle.enabled}
                onChange={(event) => {
                  const period = clampPeriod(event.target.value)
                  if (period !== null) update(row.key, { period })
                }}
              />
            </label>
          </div>
        )
      })}

      <ProfileSettingsPanel
        profiles={profiles}
        selectedProfileId={selectedProfileId}
        settings={profileSettings}
        drawing={drawing}
        onProfilesChange={onProfilesChange}
        onSettingsChange={onProfileSettingsChange}
        onDrawingChange={onDrawingChange}
      />

      <BoxPanel
        boxes={boxes}
        boxStyle={boxStyle}
        boxTool={boxTool}
        selectedBoxId={selectedBoxId}
        onBoxesChange={onBoxesChange}
        onBoxStyleChange={onBoxStyleChange}
        onBoxToolChange={onBoxToolChange}
        onSelectedBoxChange={onSelectedBoxChange}
      />
    </section>
  )
}
