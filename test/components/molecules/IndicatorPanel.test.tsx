import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { IndicatorPanel } from '@/components/molecules/IndicatorPanel'
import {
  DEFAULT_INDICATOR_SETTINGS,
  type IndicatorSettings,
} from '@/components/utils/indicatorLines'
import {
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import { DEFAULT_BOX_STYLE, createPositionBox, type ChartBox } from '@/components/utils/boxDrawing'
import { Timeframe } from '@/domain/candles/timeframe'
import { withTz } from '../../support/timezone'

function renderPanel(settings: IndicatorSettings = DEFAULT_INDICATOR_SETTINGS) {
  const onChange = vi.fn()
  render(<IndicatorPanel settings={settings} onChange={onChange} />)
  return { onChange }
}

describe('IndicatorPanel', () => {
  it('muestra los cuatro indicadores con sus periodos por defecto', () => {
    renderPanel()

    expect(screen.getByRole('checkbox', { name: /SMA/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /EMA/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /RSI/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Mínimo/ })).not.toBeChecked()

    expect(screen.getByLabelText('Periodo de SMA')).toHaveValue(20)
    expect(screen.getByLabelText('Periodo de EMA')).toHaveValue(20)
    expect(screen.getByLabelText('Periodo de RSI')).toHaveValue(14)
    expect(screen.getByLabelText('Periodo de Mínimo')).toHaveValue(20)
  })

  it('resalta el perfil seleccionado en la lista', () => {
    render(
      <IndicatorPanel
        settings={DEFAULT_INDICATOR_SETTINGS}
        onChange={vi.fn()}
        profiles={[
          { id: 'vp1', from: 1_000, to: 2_000, toExclusive: 2_001 },
          { id: 'vp2', from: 3_000, to: 4_000, toExclusive: 4_001 },
        ]}
        selectedProfileId="vp2"
      />,
    )

    const items = screen.getByTestId('profile-list').querySelectorAll('li')
    expect(items[0]?.className).toBe('profile-list__item')
    expect(items[1]?.className).toBe('profile-list__item is-selected')
  })

  it('notifica al activar un indicador', () => {
    const { onChange } = renderPanel()

    fireEvent.click(screen.getByRole('checkbox', { name: /RSI/ }))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_INDICATOR_SETTINGS,
      rsi: { enabled: true, period: 14 },
    })
  })

  it('notifica al activar el mínimo con su periodo por defecto', () => {
    const { onChange } = renderPanel()

    fireEvent.click(screen.getByRole('checkbox', { name: /Mínimo/ }))

    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_INDICATOR_SETTINGS,
      lowestLow: { enabled: true, period: 20 },
    })
  })

  it('notifica al desactivar un indicador', () => {
    const { onChange } = renderPanel()

    fireEvent.click(screen.getByRole('checkbox', { name: /SMA/ }))

    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_INDICATOR_SETTINGS,
      sma: { enabled: false, period: 20 },
    })
  })

  it('notifica al cambiar el periodo conservando el resto de la configuración', () => {
    const { onChange } = renderPanel()

    fireEvent.change(screen.getByLabelText('Periodo de EMA'), { target: { value: '55' } })

    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_INDICATOR_SETTINGS,
      ema: { enabled: false, period: 55 },
    })
  })

  it('ignora periodos que no sean enteros >= 1', () => {
    const { onChange } = renderPanel()

    fireEvent.change(screen.getByLabelText('Periodo de SMA'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Periodo de SMA'), { target: { value: '-3' } })
    fireEvent.change(screen.getByLabelText('Periodo de SMA'), { target: { value: '2.5' } })
    fireEvent.change(screen.getByLabelText('Periodo de SMA'), { target: { value: '' } })

    expect(onChange).not.toHaveBeenCalled()
  })

  it('deshabilita el campo de periodo cuando el indicador está apagado', () => {
    renderPanel()

    expect(screen.getByLabelText('Periodo de SMA')).not.toBeDisabled()
    expect(screen.getByLabelText('Periodo de EMA')).toBeDisabled()
    expect(screen.getByLabelText('Periodo de RSI')).toBeDisabled()
  })

  it('refleja los cambios de configuración recibidos por props', () => {
    const settings: IndicatorSettings = {
      sma: { enabled: true, period: 7 },
      ema: { enabled: true, period: 21 },
      rsi: { enabled: true, period: 9 },
      lowestLow: { enabled: true, period: 50 },
    }
    renderPanel(settings)

    expect(screen.getByLabelText('Periodo de SMA')).toHaveValue(7)
    expect(screen.getByLabelText('Periodo de EMA')).toHaveValue(21)
    expect(screen.getByLabelText('Periodo de RSI')).toHaveValue(9)
    expect(screen.getByLabelText('Periodo de Mínimo')).toHaveValue(50)
    expect(screen.getByRole('checkbox', { name: /EMA/ })).toBeChecked()
  })
})

describe('IndicatorPanel · Fixed Range Volume Profile', () => {
  const RANGE: VolumeProfileSpec = {
    id: 'vp1',
    from: 1_700_000_000_000,
    to: 1_700_003_600_000,
    toExclusive: 1_700_007_200_000,
  }

  function renderProfilePanel(props: Partial<Parameters<typeof IndicatorPanel>[0]> = {}) {
    const onChange = vi.fn()
    const onProfilesChange = vi.fn()
    const onProfileSettingsChange = vi.fn()
    render(
      <IndicatorPanel
        settings={DEFAULT_INDICATOR_SETTINGS}
        onChange={onChange}
        profiles={[RANGE]}
        profileSettings={DEFAULT_VOLUME_PROFILE_SETTINGS}
        onProfilesChange={onProfilesChange}
        onProfileSettingsChange={onProfileSettingsChange}
        {...props}
      />,
    )
    return { onProfilesChange, onProfileSettingsChange }
  }

  it('ya no tiene botón de herramienta: esa decisión vive en la toolbar', () => {
    renderProfilePanel()

    expect(screen.queryByRole('button', { name: 'Añadir rango' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument()
    expect(screen.queryByText(/fijar el inicio/)).not.toBeInTheDocument()
  })

  it('lista los rangos dibujados y permite borrarlos', () => {
    const { onProfilesChange } = renderProfilePanel()

    // formatChartTime en UTC de los dos extremos del rango.
    expect(screen.getByTestId('profile-list')).toHaveTextContent(
      '2023-11-14 22:13 → 2023-11-14 23:13',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Borrar rango' }))
    expect(onProfilesChange).toHaveBeenCalledWith([])
  })

  it('con timeframe 1d los rangos se muestran en UTC aunque el navegador esté en otro huso (D5)', () => {
    withTz('Asia/Tokyo', () => {
      renderProfilePanel({ timeframe: Timeframe.DAY })

      expect(screen.getByTestId('profile-list')).toHaveTextContent(
        '2023-11-14 22:13 → 2023-11-14 23:13',
      )
    })
  })

  it('con timeframe intradía los rangos se muestran en el huso del navegador (D5)', () => {
    withTz('Asia/Tokyo', () => {
      renderProfilePanel({ timeframe: Timeframe.HOUR })

      expect(screen.getByTestId('profile-list')).toHaveTextContent(
        '2023-11-15 07:13 → 2023-11-15 08:13',
      )
    })
  })

  it('sin rangos muestra el estado vacío', () => {
    renderProfilePanel({ profiles: [] })

    expect(screen.getByText('Sin rangos dibujados.')).toBeInTheDocument()
    expect(screen.queryByTestId('profile-list')).not.toBeInTheDocument()
  })

  it('ignora los ajustes fuera de rango (filas y value area)', () => {
    const { onProfileSettingsChange } = renderProfilePanel()

    fireEvent.change(screen.getByLabelText('Filas'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Filas'), { target: { value: '2.5' } })
    fireEvent.change(screen.getByLabelText('Value area %'), { target: { value: '150' } })
    fireEvent.change(screen.getByLabelText('Ancho %'), { target: { value: '0' } })

    expect(onProfileSettingsChange).not.toHaveBeenCalled()
  })

  it('actualiza filas y value area conservando el resto de los ajustes', () => {
    const { onProfileSettingsChange } = renderProfilePanel()

    fireEvent.change(screen.getByLabelText('Filas'), { target: { value: '120' } })
    expect(onProfileSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      rows: 120,
    })

    fireEvent.change(screen.getByLabelText('Value area %'), { target: { value: '68' } })
    expect(onProfileSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      valueAreaPct: 68,
    })
  })

  it('cambia el modo, el ancho y el lado del histograma', () => {
    const { onProfileSettingsChange } = renderProfilePanel()

    fireEvent.change(screen.getByLabelText('Modo'), { target: { value: 'delta' } })
    expect(onProfileSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      mode: 'delta',
    })

    fireEvent.change(screen.getByLabelText('Ancho %'), { target: { value: '60' } })
    expect(onProfileSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      widthPct: 60,
    })

    fireEvent.change(screen.getByLabelText('Lado'), { target: { value: 'right' } })
    expect(onProfileSettingsChange).toHaveBeenCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      placement: 'right',
    })
  })

  it('conmuta las visibilidades POC, VAH, VAL y Caja', () => {
    const { onProfileSettingsChange } = renderProfilePanel()

    fireEvent.click(screen.getByRole('checkbox', { name: 'POC' }))
    expect(onProfileSettingsChange).toHaveBeenLastCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      showPoc: false,
    })

    fireEvent.click(screen.getByRole('checkbox', { name: 'Caja' }))
    expect(onProfileSettingsChange).toHaveBeenLastCalledWith({
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      showBox: false,
    })
  })

  it('refleja los ajustes recibidos por props', () => {
    const settings: VolumeProfileSettings = {
      ...DEFAULT_VOLUME_PROFILE_SETTINGS,
      rows: 500,
      mode: 'updown',
      placement: 'right',
      showPoc: false,
    }
    renderProfilePanel({ profileSettings: settings })

    expect(screen.getByLabelText('Filas')).toHaveValue(500)
    expect(screen.getByLabelText('Modo')).toHaveValue('updown')
    expect(screen.getByLabelText('Lado')).toHaveValue('right')
    expect(screen.getByRole('checkbox', { name: 'POC' })).not.toBeChecked()
  })
})

describe('IndicatorPanel · Cajas', () => {
  const BOX: ChartBox = {
    id: 'box1',
    from: 1_700_000_000_000,
    to: 1_700_003_600_000,
    top: 200,
    bottom: 100,
    style: DEFAULT_BOX_STYLE,
  }

  function renderBoxPanel(props: Partial<Parameters<typeof IndicatorPanel>[0]> = {}) {
    const onBoxesChange = vi.fn()
    const onBoxStyleChange = vi.fn()
    const onSelectedBoxChange = vi.fn()
    render(
      <IndicatorPanel
        settings={DEFAULT_INDICATOR_SETTINGS}
        onChange={vi.fn()}
        boxes={[BOX]}
        onBoxesChange={onBoxesChange}
        onBoxStyleChange={onBoxStyleChange}
        onSelectedBoxChange={onSelectedBoxChange}
        {...props}
      />,
    )
    return { onBoxesChange, onBoxStyleChange, onSelectedBoxChange }
  }

  it('ya no tiene botón de herramienta: esa decisión vive en la toolbar', () => {
    renderBoxPanel()

    expect(screen.queryByRole('button', { name: 'Añadir caja' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument()
    expect(screen.queryByText(/fijar una esquina/)).not.toBeInTheDocument()
  })

  it('muestra el ratio riesgo/beneficio de la posición seleccionada', () => {
    const position = createPositionBox({
      kind: 'long',
      time: 1_000,
      entry: 100,
      visibleLow: 90,
      visibleHigh: 110,
      lastTime: 3_000,
      style: DEFAULT_BOX_STYLE,
    })

    renderBoxPanel({ boxes: [position], selectedBoxId: position.id })

    expect(screen.getByTestId('box-ratio')).toHaveTextContent('1.00')
  })

  it('una caja normal no muestra ratio', () => {
    renderBoxPanel()

    expect(screen.queryByTestId('box-ratio')).not.toBeInTheDocument()
  })

  it('lista las cajas y permite seleccionarlas y borrarlas', () => {
    const { onSelectedBoxChange, onBoxesChange } = renderBoxPanel()

    fireEvent.click(screen.getByRole('button', { name: 'Caja 1' }))
    expect(onSelectedBoxChange).toHaveBeenCalledWith('box1')

    fireEvent.click(screen.getByRole('button', { name: 'Borrar caja 1' }))
    expect(onBoxesChange).toHaveBeenCalledWith([])
  })

  it('sin cajas muestra el estado vacío', () => {
    renderBoxPanel({ boxes: [] })

    expect(screen.getByText('Sin cajas dibujadas.')).toBeInTheDocument()
  })

  it('los controles afectan al estilo de la caja seleccionada', () => {
    const { onBoxesChange } = renderBoxPanel({ selectedBoxId: 'box1' })

    expect(screen.getByText('Estilo de la caja seleccionada')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/^Relleno/), { target: { value: '#abcdef' } })
    expect(onBoxesChange).toHaveBeenCalledWith([
      { ...BOX, style: { ...BOX.style, fill: '#abcdef' } },
    ])

    fireEvent.change(screen.getByLabelText('Opacidad del interior'), { target: { value: '0.5' } })
    expect(onBoxesChange).toHaveBeenLastCalledWith([
      { ...BOX, style: { ...BOX.style, fillOpacity: 0.5 } },
    ])
  })

  it('sin selección los controles cambian el estilo por defecto de las nuevas', () => {
    const { onBoxStyleChange } = renderBoxPanel()

    expect(screen.getByText('Estilo por defecto')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/^Contorno/), { target: { value: '#00ff00' } })
    expect(onBoxStyleChange).toHaveBeenCalledWith({
      ...DEFAULT_BOX_STYLE,
      stroke: '#00ff00',
    })

    fireEvent.change(screen.getByLabelText('Opacidad del contorno'), {
      target: { value: '0.25' },
    })
    expect(onBoxStyleChange).toHaveBeenLastCalledWith({
      ...DEFAULT_BOX_STYLE,
      strokeOpacity: 0.25,
    })
  })

  it('admite los extremos de opacidad (0 % y 100 %)', () => {
    const { onBoxStyleChange } = renderBoxPanel()

    fireEvent.change(screen.getByLabelText('Opacidad del interior'), { target: { value: '0' } })
    expect(onBoxStyleChange).toHaveBeenLastCalledWith({
      ...DEFAULT_BOX_STYLE,
      fillOpacity: 0,
    })

    fireEvent.change(screen.getByLabelText('Opacidad del interior'), { target: { value: '1' } })
    expect(onBoxStyleChange).toHaveBeenLastCalledWith({
      ...DEFAULT_BOX_STYLE,
      fillOpacity: 1,
    })
  })
})
