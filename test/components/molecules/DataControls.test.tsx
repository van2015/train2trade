import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import {
  DataControls,
  buildRange,
  type DataControlsProps,
} from '@/components/molecules/DataControls'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'

const BTC_USDT = Instrument.of('BTC', 'USDT')

function renderControls(overrides: Partial<DataControlsProps> = {}) {
  const onInstrumentChange = vi.fn()
  const onTimeframeChange = vi.fn()
  const onCandleStoreChange = vi.fn()
  const onProviderChange = vi.fn()
  const onKeyChange = vi.fn()
  const onFetch = vi.fn()
  const onRefresh = vi.fn()
  const utils = render(
    <DataControls
      instruments={[]}
      catalog={[]}
      instrument={BTC_USDT}
      timeframe={Timeframe.HOUR}
      provider="binance"
      busy={false}
      candleStore="indexeddb"
      apiKey=""
      live={false}
      onProviderChange={onProviderChange}
      onKeyChange={onKeyChange}
      onInstrumentChange={onInstrumentChange}
      onTimeframeChange={onTimeframeChange}
      onCandleStoreChange={onCandleStoreChange}
      onFetch={onFetch}
      onRefresh={onRefresh}
      {...overrides}
    />,
  )
  return {
    onInstrumentChange,
    onTimeframeChange,
    onCandleStoreChange,
    onProviderChange,
    onKeyChange,
    onFetch,
    onRefresh,
    rerender: utils.rerender,
  }
}

describe('buildRange', () => {
  it('devuelve undefined cuando ambos campos están vacíos', () => {
    expect(buildRange('', '')).toBeUndefined()
  })

  it('interpreta from como inicio del día UTC y to como final del día', () => {
    expect(buildRange('2024-01-01', '')).toEqual({ from: 1_704_067_200_000, to: undefined })
    expect(buildRange('', '2024-01-01')).toEqual({
      from: undefined,
      to: 1_704_153_599_999,
    })
  })

  it('convierte un rango completo', () => {
    const range = buildRange('2024-01-01', '2024-01-31')
    expect(range?.from).toBe(1_704_067_200_000)
    expect(range?.to).toBe(1_706_745_599_999)
  })

  it('lanza RangeError si el rango está invertido', () => {
    expect(() => buildRange('2024-02-01', '2024-01-01')).toThrow(RangeError)
    expect(() => buildRange('2024-02-01', '2024-01-01')).toThrow(/posterior/)
  })

  it('acepta el mismo día en ambos extremos', () => {
    const range = buildRange('2024-01-01', '2024-01-01')
    expect(range?.from).toBeLessThan(range?.to ?? 0)
  })

  it('lanza RangeError con fechas malformadas', () => {
    expect(() => buildRange('no-es-fecha', '')).toThrow(RangeError)
    expect(() => buildRange('', 'tampoco')).toThrow(RangeError)
  })
})

describe('DataControls', () => {
  it('muestra el instrumento y el timeframe actuales', () => {
    renderControls()

    expect(screen.getByLabelText('Instrumento')).toHaveValue('BTC/USDT')
    expect(screen.getByLabelText('Timeframe')).toHaveValue('1h')
  })

  it('lista todos los timeframes soportados', () => {
    renderControls()

    const options = within(screen.getByLabelText('Timeframe'))
      .getAllByRole('option')
      .map((option) => option.textContent)
    expect(options).toEqual(['1m', '5m', '15m', '1h', '4h', '1d'])
  })

  it('notifica al cambiar el timeframe', () => {
    const { onTimeframeChange } = renderControls()

    fireEvent.change(screen.getByLabelText('Timeframe'), { target: { value: '4h' } })

    expect(onTimeframeChange).toHaveBeenCalledWith(Timeframe.FOUR_HOURS)
  })

  it('notifica al escribir un instrumento válido', () => {
    const { onInstrumentChange } = renderControls()

    fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH/USDT' } })

    expect(onInstrumentChange).toHaveBeenCalledWith(Instrument.of('ETH', 'USDT'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('no notifica un instrumento inválido mientras se escribe', () => {
    const { onInstrumentChange } = renderControls()

    fireEvent.change(screen.getByLabelText('Instrumento'), { target: { value: 'ETH' } })

    expect(onInstrumentChange).not.toHaveBeenCalled()
  })

  it('muestra un error y revierte el valor al salir con un instrumento inválido', () => {
    const { onInstrumentChange } = renderControls()
    const input = screen.getByLabelText('Instrumento')

    fireEvent.change(input, { target: { value: 'cualquier cosa' } })
    fireEvent.blur(input)

    expect(onInstrumentChange).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/BASE\/QUOTE/)
    expect(input).toHaveValue('BTC/USDT')
  })

  it('saca el error al salir con el valor válido actual', () => {
    renderControls()
    const input = screen.getByLabelText('Instrumento')

    fireEvent.change(input, { target: { value: 'ETH' } })
    fireEvent.blur(input)
    expect(screen.getByRole('alert')).toBeInTheDocument()

    fireEvent.change(input, { target: { value: 'SOL/USDT' } })
    fireEvent.blur(input)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('muestra las sugerencias de instrumentos en el desplegable', () => {
    // D5 (multi-provider-plan): sin catálogo ni almacenados quedan las
    // sugerencias fijas; con datos propios mandan esos (ver «sugerencias»).
    renderControls({ instruments: [Instrument.of('DOGE', 'USDT')] })

    const values = [...document.querySelectorAll('#data-controls__instruments option')].map(
      (option) => option.getAttribute('value'),
    )
    expect(values).toEqual(['DOGE/USDT'])
  })

  it('descarga sin rango cuando las fechas están vacías', () => {
    const { onFetch } = renderControls()

    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    expect(onFetch).toHaveBeenCalledWith(undefined)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('descarga con el rango indicado', () => {
    const { onFetch } = renderControls()

    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2024-01-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2024-01-31' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    expect(onFetch).toHaveBeenCalledWith({ from: 1_704_067_200_000, to: 1_706_745_599_999 })
  })

  it('no descarga y muestra error si el rango está invertido', () => {
    const { onFetch } = renderControls()

    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2024-02-01' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2024-01-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descargar velas' }))

    expect(onFetch).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/posterior/)
  })

  it('deshabilita el botón mientras hay una descarga en curso', () => {
    renderControls({ busy: true })

    expect(screen.getByRole('button', { name: 'Descargando…' })).toBeDisabled()
  })

  it('re-descarga el rango visible al pulsar su botón', () => {
    const { onRefresh } = renderControls()

    fireEvent.click(screen.getByRole('button', { name: 'Re-descargar rango visible' }))

    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('deshabilita también la re-descarga mientras hay una descarga en curso', () => {
    renderControls({ busy: true })

    expect(screen.getByRole('button', { name: 'Re-descargar rango visible' })).toBeDisabled()
  })

  it('ofrece los dos proveedores de almacenamiento con el activo seleccionado', () => {
    renderControls({ candleStore: 'storage' })

    const select = screen.getByLabelText('Almacenamiento')
    expect(select).toHaveValue('storage')
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['IndexedDB', 'Local (localStorage)'])
  })

  it('notifica al cambiar el proveedor de almacenamiento', () => {
    const { onCandleStoreChange } = renderControls()

    fireEvent.change(screen.getByLabelText('Almacenamiento'), { target: { value: 'indexeddb' } })

    expect(onCandleStoreChange).toHaveBeenCalledWith('indexeddb')
  })

  describe('selector de proveedor de datos (T7)', () => {
    it('ofrece los proveedores del registro con el activo seleccionado', () => {
      renderControls({ provider: 'bybit' })

      const select = screen.getByLabelText('Proveedor')
      expect(select).toHaveValue('bybit')
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Binance', 'Bybit', 'Bitget', 'SimpleFX'])
    })

    it('notifica al cambiar el proveedor de datos', () => {
      const { onProviderChange } = renderControls()

      fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'bybit' } })

      expect(onProviderChange).toHaveBeenCalledWith('bybit')
    })
  })

  describe('sugerencias del catálogo (D5)', () => {
    it('une el catálogo del proveedor con los instrumentos almacenados', () => {
      renderControls({
        catalog: [Instrument.of('ADA', 'USDT'), Instrument.of('BTC', 'USDT')],
        instruments: [Instrument.of('DOGE', 'USDT')],
      })

      const values = [...document.querySelectorAll('#data-controls__instruments option')].map(
        (option) => option.getAttribute('value'),
      )
      expect(values).toEqual(['ADA/USDT', 'BTC/USDT', 'DOGE/USDT'])
    })

    it('las sugerencias fijas solo aparecen cuando no hay catálogo ni almacenados', () => {
      renderControls({ catalog: [Instrument.of('ADA', 'USDT')] })

      const values = [...document.querySelectorAll('#data-controls__instruments option')].map(
        (option) => option.getAttribute('value'),
      )
      expect(values).toEqual(['ADA/USDT'])
      expect(values).not.toContain('SOL/USDT')
    })
  })

  describe('clave API del proveedor (T5, live-feed-plan D8)', () => {
    it('el campo es de tipo password con la key vigente', () => {
      renderControls({ provider: 'bybit', apiKey: 'secreta' })

      const input = screen.getByLabelText('Clave API') as HTMLInputElement
      expect(input.type).toBe('password')
      expect(input.value).toBe('secreta')
    })

    it('«Guardar clave» notifica la key recortada', () => {
      const { onKeyChange } = renderControls()
      const input = screen.getByLabelText('Clave API')

      fireEvent.change(input, { target: { value: '  mi-key  ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar clave' }))

      expect(onKeyChange).toHaveBeenCalledWith('mi-key')
    })

    it('«Quitar» solo aparece con key y la vacía', () => {
      const { onKeyChange } = renderControls({ apiKey: 'secreta' })

      fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))

      expect(onKeyChange).toHaveBeenCalledWith('')
    })

    it('la pista dice si el proveedor necesita o no key (D2)', () => {
      renderControls({ provider: 'binance' })
      expect(screen.getByTestId('apikey-hint')).toHaveTextContent('sin clave')
    })
  })

  describe('indicador en vivo (T5)', () => {
    it('«En vivo» solo se muestra cuando el feed emite', () => {
      const { rerender } = renderControls({ live: false })
      expect(screen.queryByTestId('live-indicator')).not.toBeInTheDocument()

      rerender(
        <DataControls
          instruments={[]}
          catalog={[]}
          instrument={BTC_USDT}
          timeframe={Timeframe.HOUR}
          provider="binance"
          busy={false}
          candleStore="indexeddb"
          apiKey=""
          live
          onProviderChange={vi.fn()}
          onKeyChange={vi.fn()}
          onRefresh={vi.fn()}
          onInstrumentChange={vi.fn()}
          onTimeframeChange={vi.fn()}
          onCandleStoreChange={vi.fn()}
          onFetch={vi.fn()}
        />,
      )
      expect(screen.getByTestId('live-indicator')).toHaveTextContent('En vivo')
    })
  })
})
