import { Button } from '@/components/atoms/Button'
import { Field } from '@/components/atoms/Field'
import { Hint } from '@/components/atoms/Hint'
import { formatChartTime } from '@/components/utils/chartData'
import { clampInt } from '@/components/utils/numberInput'
import {
  type VolumeProfileMode,
  type VolumeProfilePlacement,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'

export interface ProfileSettingsPanelProps {
  profiles: readonly VolumeProfileSpec[]
  /** Perfil seleccionado en el gráfico (se resalta en la lista). */
  selectedProfileId?: string | null
  settings: VolumeProfileSettings
  /** Modo "añadir rango" armado. */
  drawing: boolean
  onProfilesChange?: (profiles: VolumeProfileSpec[]) => void
  onSettingsChange?: (settings: VolumeProfileSettings) => void
  onDrawingChange?: (drawing: boolean) => void
}

/** Sección Fixed Range VP: rangos dibujados + ajustes del perfil. */
export function ProfileSettingsPanel({
  profiles,
  selectedProfileId = null,
  settings,
  drawing,
  onProfilesChange,
  onSettingsChange,
  onDrawingChange,
}: ProfileSettingsPanelProps) {
  const update = (patch: Partial<VolumeProfileSettings>) => {
    onSettingsChange?.({ ...settings, ...patch })
  }

  return (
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
            <li
              key={profile.id}
              className={
                profile.id === selectedProfileId
                  ? 'profile-list__item is-selected'
                  : 'profile-list__item'
              }
            >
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
          value={settings.rows}
          onChange={(event) => {
            const rows = clampInt(event.target.value, 1, 1000)
            if (rows !== null) update({ rows })
          }}
        />
      </Field>
      <Field label="Value area %">
        <input
          type="number"
          min={0}
          max={100}
          step={1}
          value={settings.valueAreaPct}
          onChange={(event) => {
            const valueAreaPct = clampInt(event.target.value, 0, 100)
            if (valueAreaPct !== null) update({ valueAreaPct })
          }}
        />
      </Field>
      <Field label="Modo">
        <select
          value={settings.mode}
          onChange={(event) => update({ mode: event.target.value as VolumeProfileMode })}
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
          value={settings.widthPct}
          onChange={(event) => {
            const widthPct = clampInt(event.target.value, 1, 100)
            if (widthPct !== null) update({ widthPct })
          }}
        />
      </Field>
      <Field label="Lado">
        <select
          value={settings.placement}
          onChange={(event) => update({ placement: event.target.value as VolumeProfilePlacement })}
        >
          <option value="left">Izquierda</option>
          <option value="right">Derecha</option>
        </select>
      </Field>
      <Field check label="POC">
        <input
          type="checkbox"
          checked={settings.showPoc}
          onChange={(event) => update({ showPoc: event.target.checked })}
        />
      </Field>
      <Field check label="VAH">
        <input
          type="checkbox"
          checked={settings.showVah}
          onChange={(event) => update({ showVah: event.target.checked })}
        />
      </Field>
      <Field check label="VAL">
        <input
          type="checkbox"
          checked={settings.showVal}
          onChange={(event) => update({ showVal: event.target.checked })}
        />
      </Field>
      <Field check label="Caja">
        <input
          type="checkbox"
          checked={settings.showBox}
          onChange={(event) => update({ showBox: event.target.checked })}
        />
      </Field>
    </div>
  )
}
