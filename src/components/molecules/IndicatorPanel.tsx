import { Button } from '@/components/atoms/Button'
import { Field } from '@/components/atoms/Field'
import { Hint } from '@/components/atoms/Hint'
import {
  formatChartTime,
  type IndicatorSettings,
  type IndicatorToggle,
} from '@/components/utils/chartData'
import {
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type VolumeProfileMode,
  type VolumeProfilePlacement,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'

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

function clampPeriod(raw: string): number | null {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) return null
  return value
}

/** Entero dentro de `[min, max]`; cualquier otra entrada se ignora (campo controlado). */
function clampInt(raw: string, min: number, max: number): number | null {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) return null
  return value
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
  onProfilesChange,
  onProfileSettingsChange,
  onDrawingChange,
}: IndicatorPanelProps) {
  const update = (key: keyof IndicatorSettings, patch: Partial<IndicatorToggle>) => {
    onChange({ ...settings, [key]: { ...settings[key], ...patch } })
  }

  const updateProfile = (patch: Partial<VolumeProfileSettings>) => {
    onProfileSettingsChange?.({ ...profileSettings, ...patch })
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

      <div className="profile-panel" aria-label="Fixed Range Volume Profile">
        <div className="indicator-row">
          <span className="indicator-row__name">Fixed Range VP</span>
          <Button variant="ghost" onClick={() => onDrawingChange?.(!drawing)}>
            {drawing ? 'Cancelar' : 'Añadir rango'}
          </Button>
        </div>

        {drawing && (
          <Hint>
            Haz clic en el gráfico para fijar el inicio y otro para cerrar el rango (Esc cancela).
          </Hint>
        )}

        {profiles.length === 0 ? (
          <Hint>Sin rangos dibujados.</Hint>
        ) : (
          <ul className="profile-list" data-testid="profile-list">
            {profiles.map((profile) => (
              <li key={profile.id} className="profile-list__item">
                <span>
                  {formatChartTime(profile.from)} → {formatChartTime(profile.to)}
                </span>
                <Button
                  variant="ghost"
                  aria-label="Borrar rango"
                  onClick={() =>
                    onProfilesChange?.(profiles.filter((other) => other.id !== profile.id))
                  }
                >
                  ✕
                </Button>
              </li>
            ))}
          </ul>
        )}

        <Field label="Filas">
          <input
            type="number"
            min={1}
            max={1000}
            step={1}
            value={profileSettings.rows}
            onChange={(event) => {
              const rows = clampInt(event.target.value, 1, 1000)
              if (rows !== null) updateProfile({ rows })
            }}
          />
        </Field>
        <Field label="Value area %">
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            value={profileSettings.valueAreaPct}
            onChange={(event) => {
              const valueAreaPct = clampInt(event.target.value, 0, 100)
              if (valueAreaPct !== null) updateProfile({ valueAreaPct })
            }}
          />
        </Field>
        <Field label="Modo">
          <select
            value={profileSettings.mode}
            onChange={(event) => updateProfile({ mode: event.target.value as VolumeProfileMode })}
          >
            <option value="total">Total</option>
            <option value="updown">Sube/Baja</option>
            <option value="delta">Delta</option>
          </select>
        </Field>
        <Field label="Ancho %">
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            value={profileSettings.widthPct}
            onChange={(event) => {
              const widthPct = clampInt(event.target.value, 1, 100)
              if (widthPct !== null) updateProfile({ widthPct })
            }}
          />
        </Field>
        <Field label="Lado">
          <select
            value={profileSettings.placement}
            onChange={(event) =>
              updateProfile({ placement: event.target.value as VolumeProfilePlacement })
            }
          >
            <option value="left">Izquierda</option>
            <option value="right">Derecha</option>
          </select>
        </Field>
        <Field check label="POC">
          <input
            type="checkbox"
            checked={profileSettings.showPoc}
            onChange={(event) => updateProfile({ showPoc: event.target.checked })}
          />
        </Field>
        <Field check label="VAH">
          <input
            type="checkbox"
            checked={profileSettings.showVah}
            onChange={(event) => updateProfile({ showVah: event.target.checked })}
          />
        </Field>
        <Field check label="VAL">
          <input
            type="checkbox"
            checked={profileSettings.showVal}
            onChange={(event) => updateProfile({ showVal: event.target.checked })}
          />
        </Field>
        <Field check label="Caja">
          <input
            type="checkbox"
            checked={profileSettings.showBox}
            onChange={(event) => updateProfile({ showBox: event.target.checked })}
          />
        </Field>
      </div>
    </section>
  )
}
