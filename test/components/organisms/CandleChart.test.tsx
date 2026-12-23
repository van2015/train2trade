import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { PriceAlert } from '@/domain/alerts/priceAlert'
import { CandleChart } from '@/components/organisms/CandleChart'
import { CHART_COLORS } from '@/components/utils/chartColors'
import { ZOOM_QUIET_MS } from '@/components/utils/viewportGate'
import { VolumeProfilePrimitive } from '@/components/utils/volumeProfilePrimitive'
import { BoxDrawingPrimitive } from '@/components/utils/boxPrimitive'
import { DEFAULT_BOX_STYLE, createPositionBox, type ChartBox } from '@/components/utils/boxDrawing'
import { createChart } from 'lightweight-charts'
import type { ChartLine } from '@/components/utils/indicatorLines'
import type { DrawingsState } from '@/components/utils/drawings'
import type { ProfileRender, VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import { chartWindowStub } from '../../support/windows'
import {
  chartMock,
  priceScaleMock,
  seriesMock,
  timeScaleMock,
} from '../../support/lightweightChartsMock'

vi.mock('lightweight-charts', () => import('../../support/lightweightChartsMock'))

function candle(time: number, close = 100): Candle {
  return Candle.from({ time, open: 90, high: 110, low: 80, close, volume: 42 })
}

function line(overrides: Partial<ChartLine> = {}): ChartLine {
  return {
    id: 'sma',
    label: 'SMA 20',
    color: '#2962ff',
    values: [
      { time: 1_000, value: 95 },
      { time: 2_000, value: 96 },
    ],
    pane: 'price',
    ...overrides,
  }
}

/** Handler de rango visible registrado por el chart (si lo hay). */
function rangeHandler(): (visible: { from: number; to: number } | null) => void {
  return timeScaleMock.subscribeVisibleTimeRangeChange.mock.calls[0]?.[0] as never
}

beforeEach(() => {
  vi.clearAllMocks()
  seriesMock.created.length = 0
  // El eje de tiempo del mock devuelve las coordenadas en segundos (identidad).
  timeScaleMock.coordinateToTime.mockImplementation((x) => x)
  priceScaleMock.getVisibleRange.mockReturnValue(null)
})

describe('CandleChart', () => {
  it('crea el gráfico en el contenedor al montar y lo destruye al desmontar', () => {
    const { unmount } = render(<CandleChart window={chartWindowStub()} />)

    expect(createChart).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createChart).mock.calls[0]?.[0]).toBeInstanceOf(HTMLDivElement)

    unmount()
    expect(chartMock.remove).toHaveBeenCalledTimes(1)
  })

  it('añade las series de velas y volumen al crear el gráfico', () => {
    render(<CandleChart window={chartWindowStub()} />)

    expect(chartMock.addSeries).toHaveBeenCalledTimes(2)
    expect(chartMock.addSeries.mock.calls[0]?.[0]).toBe('CandlestickSeries')
    expect(chartMock.addSeries.mock.calls[1]?.[0]).toBe('HistogramSeries')
    // El volumen va en una escala overlay (id vacío) con margen inferior.
    expect(chartMock.addSeries.mock.calls[1]?.[1]).toMatchObject({ priceScaleId: '' })
  })

  describe('huso de las horas (plan local-timezone)', () => {
    /** Opciones con las que se creó el chart (`DeepPartial` de LWC aplana las funciones). */
    function chartTimeOptions(): {
      timeScale?: { tickMarkFormatter?: (time: number, type: number, locale: string) => string }
      localization?: { timeFormatter?: (time: number) => string }
    } {
      const options = vi.mocked(createChart).mock.calls[0]?.[1]
      return (options ?? {}) as never
    }

    it('formatea el eje por tipo de tick: fecha en UTC y hora en el navegador', () => {
      render(<CandleChart window={chartWindowStub()} />)

      const tick = chartTimeOptions().timeScale?.tickMarkFormatter
      // Con TZ=UTC en los tests (vitest.config) aquí se prueba el cableado
      // (D3); el desfase real lo cubre chartFormat.test con un TZ explícito.
      expect(tick?.(1_700_000_000, 3, 'en')).toBe('22:13') // Time
      expect(tick?.(1_700_000_000, 2, 'en')).toBe('14') // DayOfMonth (UTC)
      expect(tick?.(1_700_000_000, 0, 'en')).toBe('2023') // Year (UTC)
    })

    it('la etiqueta del crosshair cambia con el timeframe (UTC en 1d)', () => {
      const { rerender } = render(<CandleChart window={chartWindowStub()} />)

      expect(chartTimeOptions().localization?.timeFormatter?.(1_700_000_000)).toBe('22:13')

      rerender(<CandleChart window={chartWindowStub()} timeframe={Timeframe.DAY} />)

      const applied = vi.mocked(chartMock.applyOptions).mock.calls.at(-1)?.[0] as {
        localization?: { timeFormatter?: (time: number) => string }
      }
      expect(applied.localization?.timeFormatter?.(1_700_000_000)).toBe('2023-11-14')
    })
  })

  it('pasa los datos de velas y volumen a sus series y hace fitContent', () => {
    const candles = [candle(1_000), candle(2_000, 120)]
    render(<CandleChart window={chartWindowStub({ candles })} />)

    const [candleSeries, volumeSeries] = seriesMock.created
    expect(candleSeries?.setData).toHaveBeenCalledWith([
      { time: 1, open: 90, high: 110, low: 80, close: 100 },
      { time: 2, open: 90, high: 110, low: 80, close: 120 },
    ])
    expect(volumeSeries?.setData).toHaveBeenCalledTimes(1)
    expect(volumeSeries?.setData.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ time: 1, value: 42 }),
      expect.objectContaining({ time: 2, value: 42 }),
    ])
    expect(chartMock.timeScaleMock.fitContent).toHaveBeenCalledTimes(1)
    expect(chartMock.timeScaleMock.setVisibleRange).not.toHaveBeenCalled()
  })

  it('actualiza el formato de precio según el último cierre', () => {
    const { rerender } = render(
      <CandleChart window={chartWindowStub({ candles: [candle(1_000, 0.0000123)] })} />,
    )

    const [candleSeries] = seriesMock.created
    expect(candleSeries?.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        priceFormat: { type: 'price', precision: 8, minMove: 0.00000001 },
      }),
    )

    rerender(<CandleChart window={chartWindowStub({ candles: [candle(1_000, 75_000)] })} />)
    expect(candleSeries?.applyOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }),
    )
  })

  it('crea una serie por línea de indicador en el panel principal', () => {
    render(<CandleChart window={chartWindowStub({ lines: [line()] })} />)

    // Índices 0 y 1: velas y volumen; el 2 es la línea del indicador.
    expect(chartMock.addSeries).toHaveBeenCalledTimes(3)
    expect(chartMock.addSeries.mock.calls[2]?.[0]).toBe('LineSeries')
    expect(chartMock.addSeries.mock.calls[2]?.[2]).toBe(0)
    expect(seriesMock.created[2]?.setData).toHaveBeenCalledWith([
      { time: 1, value: 95 },
      { time: 2, value: 96 },
    ])
  })

  it('las líneas de panel inferior se añaden al panel 1 con rango fijo', () => {
    render(
      <CandleChart
        window={chartWindowStub({
          lines: [
            line({ id: 'rsi', label: 'RSI 14', pane: 'lower', fixedRange: { min: 0, max: 100 } }),
          ],
        })}
      />,
    )

    expect(chartMock.addSeries.mock.calls[2]?.[2]).toBe(1)

    const options = chartMock.addSeries.mock.calls[2]?.[1] as {
      autoscaleInfoProvider: () => { priceRange: { minValue: number; maxValue: number } }
    }
    expect(options.autoscaleInfoProvider()).toEqual({
      priceRange: { minValue: 0, maxValue: 100 },
    })
  })

  it('dibuja las líneas de referencia de un indicador', () => {
    render(
      <CandleChart
        window={chartWindowStub({
          lines: [line({ id: 'rsi', pane: 'lower', referenceLines: [30, 70] })],
        })}
      />,
    )

    const lineSeries = seriesMock.created[2]
    expect(lineSeries?.createPriceLine).toHaveBeenCalledTimes(2)
    expect(lineSeries?.createPriceLine.mock.calls[0]?.[0]).toMatchObject({ price: 30 })
    expect(lineSeries?.createPriceLine.mock.calls[1]?.[0]).toMatchObject({ price: 70 })
  })

  it('elimina la serie cuando la línea desaparece de las props', () => {
    const { rerender } = render(<CandleChart window={chartWindowStub({ lines: [line()] })} />)
    expect(chartMock.addSeries).toHaveBeenCalledTimes(3)

    rerender(<CandleChart window={chartWindowStub()} />)

    expect(chartMock.removeSeries).toHaveBeenCalledTimes(1)
    expect(chartMock.removeSeries.mock.calls[0]?.[0]).toBe(seriesMock.created[2])
  })

  it('actualiza los datos de una línea existente sin recrear la serie', () => {
    const { rerender } = render(<CandleChart window={chartWindowStub({ lines: [line()] })} />)
    const created = chartMock.addSeries.mock.calls.length

    rerender(
      <CandleChart
        window={chartWindowStub({ lines: [line({ values: [{ time: 3_000, value: 99 }] })] })}
      />,
    )

    expect(chartMock.addSeries).toHaveBeenCalledTimes(created)
    expect(seriesMock.created[2]?.setData).toHaveBeenLastCalledWith([{ time: 3, value: 99 }])
    expect(seriesMock.created[2]?.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ color: '#2962ff', title: 'SMA 20' }),
    )
  })

  it('muestra la última vela en la leyenda por defecto', () => {
    render(<CandleChart window={chartWindowStub({ candles: [candle(1_000, 123.45)] })} />)

    const legend = screen.getByTestId('chart-legend')
    expect(legend).toHaveTextContent('1970-01-01 00:00')
    expect(legend).toHaveTextContent('123.45')
    expect(legend).toHaveTextContent('Volumen')
  })

  it('la leyenda sigue al cursor con pointermove (puntero nativo)', () => {
    const candles = [candle(1_000, 100), candle(2_000, 200)]
    render(<CandleChart window={chartWindowStub({ candles })} />)
    const container = document.querySelector('.candle-chart__canvas')
    expect(container).not.toBeNull()

    // Sin tiempo (cursor fuera del chart) → vuelve a la última vela.
    fireEvent.pointerLeave(container as Element)
    expect(screen.getByTestId('chart-legend')).toHaveTextContent('200')

    // Con tiempo (coordinateToTime identidad en el mock: x en segundos) → vela bajo el cursor.
    fireEvent.pointerMove(container as Element, { clientX: 1, clientY: 100 })
    expect(screen.getByTestId('chart-legend')).toHaveTextContent('100')
    expect(screen.getByTestId('chart-legend')).toHaveTextContent('1970-01-01 00:00')

    // El puntero es nativo (un solo mecanismo): la suscripción de la librería queda intacta.
    expect(chartMock.subscribeCrosshairMove).not.toHaveBeenCalled()
  })

  it('muestra el estado vacío cuando no hay velas', () => {
    render(<CandleChart window={chartWindowStub()} />)

    expect(screen.getByTestId('chart-empty')).toHaveTextContent('Sin datos para mostrar')
    expect(screen.queryByTestId('chart-legend')).not.toBeInTheDocument()
  })

  it('oculta el estado vacío en cuanto hay velas', () => {
    const { rerender } = render(<CandleChart window={chartWindowStub()} />)
    expect(screen.getByTestId('chart-empty')).toBeInTheDocument()

    rerender(<CandleChart window={chartWindowStub({ candles: [candle(1_000)] })} />)
    expect(screen.queryByTestId('chart-empty')).not.toBeInTheDocument()
  })

  it('sincroniza varias líneas a la vez y las elimina todas juntas', () => {
    const { rerender } = render(
      <CandleChart
        window={chartWindowStub({ lines: [line(), line({ id: 'ema', label: 'EMA 20' })] })}
      />,
    )
    expect(chartMock.addSeries).toHaveBeenCalledTimes(4)

    rerender(<CandleChart window={chartWindowStub()} />)
    expect(chartMock.removeSeries).toHaveBeenCalledTimes(2)
  })

  describe('viewport (ventana ↔ chart)', () => {
    it('aplica el rango guardado de la ventana en lugar de fitContent', () => {
      render(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000)], range: { from: 1_000, to: 4_000 } })}
        />,
      )

      expect(timeScaleMock.setVisibleRange).toHaveBeenCalledWith({ from: 1, to: 4 })
      expect(timeScaleMock.fitContent).not.toHaveBeenCalled()
    })

    it('un rango nuevo de la ventana se aplica al chart', () => {
      const { rerender } = render(
        <CandleChart window={chartWindowStub({ candles: [candle(1_000)] })} />,
      )
      expect(timeScaleMock.fitContent).toHaveBeenCalledTimes(1)

      rerender(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000)], range: { from: 2_000, to: 5_000 } })}
        />,
      )

      expect(timeScaleMock.setVisibleRange).toHaveBeenCalledWith({ from: 2, to: 5 })
    })

    it('cambiar solo las líneas no vuelve a aplicar el rango', () => {
      const candles = [candle(1_000)]
      const range = { from: 1_000, to: 3_000 }
      const { rerender } = render(<CandleChart window={chartWindowStub({ candles, range })} />)
      expect(timeScaleMock.setVisibleRange).toHaveBeenCalledTimes(1)

      rerender(<CandleChart window={chartWindowStub({ candles, range, lines: [line()] })} />)

      expect(timeScaleMock.setVisibleRange).toHaveBeenCalledTimes(1)
      expect(timeScaleMock.fitContent).not.toHaveBeenCalled()
    })

    it('el rango acotado de la ventana se aplica aunque el chart haya emitido el ancho (D2)', () => {
      const setVisibleRange = vi.fn()
      const { rerender } = render(
        <CandleChart
          window={chartWindowStub({
            candles: [candle(1_000)],
            range: { from: 5_000, to: 10_000 },
            setVisibleRange,
          })}
        />,
      )
      expect(timeScaleMock.setVisibleRange).toHaveBeenLastCalledWith({ from: 5, to: 10 })

      // Zoom out: el chart emite un rango más ancho y la ventana lo acota (D2).
      act(() => rangeHandler()?.({ from: 0, to: 10 }))
      expect(setVisibleRange).toHaveBeenLastCalledWith({ from: 0, to: 10_000 })

      // La ventana guarda el acotado (mismos valores que al montar, objeto nuevo):
      // el effect debe volver a aplicarlo y no dejar el chart en el ancho.
      rerender(
        <CandleChart
          window={chartWindowStub({
            candles: [candle(1_000)],
            range: { from: 5_000, to: 10_000 },
            setVisibleRange,
          })}
        />,
      )
      expect(timeScaleMock.setVisibleRange).toHaveBeenLastCalledWith({ from: 5, to: 10 })
    })

    it('extiende el rango emitido al hueco visible, más allá de los datos', () => {
      const setVisibleRange = vi.fn()
      // lightweight-charts recorta el rango visible a [primera, última] vela al
      // pasarlo a tiempo; el rango LÓGICO sí llega hasta el hueco (fraccional).
      timeScaleMock.getVisibleLogicalRange.mockReturnValueOnce({ from: -0.5, to: 6 })
      const candles = [candle(1_000), candle(2_000), candle(3_000), candle(4_000)]
      render(<CandleChart window={chartWindowStub({ candles, setVisibleRange })} />)

      const handler = rangeHandler()
      act(() => handler({ from: 1, to: 4 })) // lo que la librería reporta (recortado)

      // La GapScale traduce el índice lógico con el paso nominal (1000 ms):
      // -0.5 → medio paso antes de la primera; 6 → dos pasos después de la última.
      expect(setVisibleRange).toHaveBeenCalledWith({ from: 500, to: 7_000 })
    })

    it('devuelve el rango visible a la ventana con subscribeVisibleTimeRangeChange', () => {
      const setVisibleRange = vi.fn()
      render(
        <CandleChart window={chartWindowStub({ candles: [candle(1_000)], setVisibleRange })} />,
      )

      const handler = rangeHandler()
      expect(handler).toBeDefined()

      act(() => handler({ from: 1, to: 3 }))
      expect(setVisibleRange).toHaveBeenCalledWith({ from: 1_000, to: 3_000 })

      // Sin datos visibles (null) → no hay rango que comunicar.
      act(() => handler(null))
      expect(setVisibleRange).toHaveBeenCalledTimes(1)
    })

    it('un arrastre emite un solo rango: nada hasta soltar el puntero', () => {
      const setVisibleRange = vi.fn()
      render(
        <CandleChart window={chartWindowStub({ candles: [candle(1_000)], setVisibleRange })} />,
      )
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      const handler = rangeHandler()

      fireEvent.pointerDown(container as Element, { clientX: 10, clientY: 100 })
      act(() => handler({ from: 1, to: 3 }))
      act(() => handler({ from: 1, to: 5 }))
      expect(setVisibleRange).not.toHaveBeenCalled()

      fireEvent.pointerUp(window, { clientX: 40, clientY: 100 })

      expect(setVisibleRange).toHaveBeenCalledTimes(1)
      expect(setVisibleRange).toHaveBeenCalledWith({ from: 1_000, to: 5_000 })
    })

    it('una ráfaga de zoom coalesce en un solo rango tras el silencio', () => {
      vi.useFakeTimers()
      try {
        const setVisibleRange = vi.fn()
        render(
          <CandleChart window={chartWindowStub({ candles: [candle(1_000)], setVisibleRange })} />,
        )
        const container = document.querySelector('.candle-chart__canvas')
        expect(container).not.toBeNull()
        const handler = rangeHandler()

        fireEvent.wheel(container as Element, { deltaY: -100 })
        act(() => handler({ from: 1, to: 3 }))
        fireEvent.wheel(container as Element, { deltaY: -100 })
        act(() => handler({ from: 1, to: 5 }))
        expect(setVisibleRange).not.toHaveBeenCalled()

        act(() => {
          vi.advanceTimersByTime(ZOOM_QUIET_MS)
        })

        expect(setVisibleRange).toHaveBeenCalledTimes(1)
        expect(setVisibleRange).toHaveBeenCalledWith({ from: 1_000, to: 5_000 })
      } finally {
        vi.useRealTimers()
      }
    })

    it('datos nuevos no reajustan la vista: no se vuelve a aplicar un rango decidido', () => {
      const range = { from: 1_000, to: 4_000 }
      const { rerender } = render(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000), candle(2_000)], range })}
        />,
      )
      expect(timeScaleMock.setVisibleRange).toHaveBeenCalledWith({ from: 1, to: 4 })
      const applied = timeScaleMock.setVisibleRange.mock.calls.length

      // El usuario mueve la vista: la librería emite otro rango (la ventana
      // aún no lo tiene; el rango del stub es el mismo objeto, como en la app)…
      act(() => rangeHandler()?.({ from: 2, to: 9 }))

      // …y mientras llegan datos nuevos (se pinta la última vela).
      rerender(
        <CandleChart
          window={chartWindowStub({
            candles: [candle(1_000), candle(2_000), candle(3_000)],
            range,
          })}
        />,
      )

      // Sin reajuste: la vista manda el chart, no el rango (posiblemente
      // desactualizado) de la ventana.
      expect(timeScaleMock.setVisibleRange).toHaveBeenCalledTimes(applied)
      expect(timeScaleMock.fitContent).not.toHaveBeenCalled()
    })

    it('sin datos la vista se descarta y los primeros datos la vuelven a encajar', () => {
      const { rerender } = render(
        <CandleChart window={chartWindowStub({ candles: [candle(1_000)] })} />,
      )
      expect(timeScaleMock.fitContent).toHaveBeenCalledTimes(1)
      act(() => rangeHandler()?.({ from: 1, to: 3 })) // la vista queda establecida

      // Par/proveedor nuevo: sin velas no hay vista que conservar…
      rerender(<CandleChart window={chartWindowStub({ candles: [] })} />)
      // …y con las primeras del nuevo se vuelve a encajar.
      rerender(
        <CandleChart window={chartWindowStub({ candles: [candle(1_000), candle(2_000)] })} />,
      )

      expect(timeScaleMock.fitContent).toHaveBeenCalledTimes(2)
    })
  })

  describe('Fixed Range Volume Profile', () => {
    const candles = [candle(1_000), candle(2_000), candle(3_000)]

    /** Contenedor del chart (donde se escucha el puntero). */
    function chartContainer(): Element {
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      return container as Element
    }

    /**
     * Clic real sobre el contenedor (pointerdown + click, sin movimiento): el
     * puntero vive en eventos nativos, no en las suscripciones de la librería.
     */
    function clickChart(x: number) {
      const container = chartContainer()
      fireEvent.pointerDown(container, { clientX: x, clientY: 100 })
      fireEvent.click(container, { clientX: x, clientY: 100 })
    }

    function attachedPrimitive(): VolumeProfilePrimitive {
      return seriesMock.created[0]?.attachPrimitive.mock.calls[0]?.[0] as VolumeProfilePrimitive
    }

    it('adjunta los primitivos de perfiles y de cajas a la serie de velas', () => {
      render(<CandleChart window={chartWindowStub({ candles })} />)

      expect(seriesMock.created[0]?.attachPrimitive).toHaveBeenCalledTimes(2)
      expect(attachedPrimitive()).toBeInstanceOf(VolumeProfilePrimitive)
      expect(seriesMock.created[0]?.attachPrimitive.mock.calls[1]?.[0]).toBeInstanceOf(
        BoxDrawingPrimitive,
      )
    })

    it('un perfil cuyo rango no tiene velas no se pinta (no lanza)', () => {
      const { rerender } = render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ profiles: [{ id: 'vp1', from: 50_000, to: 60_000, toExclusive: 60_001 }] }}
        />,
      )
      expect(attachedPrimitive().paneViews()[0]?.renderer()).toBeNull()

      rerender(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ profiles: [{ id: 'vp1', from: 1_000, to: 3_000, toExclusive: 3_001 }] }}
        />,
      )
      expect(attachedPrimitive().paneViews()[0]?.renderer()).not.toBeNull()
    })

    it('el primer clic ancla y el segundo cierra el rango normalizado, y desarma', () => {
      const onProfilesChange = vi.fn()
      const onToolChange = vi.fn()
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ tool: 'profile', onProfilesChange, onToolChange }}
        />,
      )

      clickChart(3)
      expect(onProfilesChange).not.toHaveBeenCalled()

      // Segundo clic hacia atrás → rango normalizado from <= to.
      clickChart(1)
      expect(onProfilesChange).toHaveBeenCalledTimes(1)
      expect(onProfilesChange).toHaveBeenCalledWith([
        { id: expect.stringMatching(/^vp\d+$/), from: 1_000, to: 3_000, toExclusive: 3_001 },
      ])
      expect(onToolChange).toHaveBeenCalledWith(null)

      // Regresión: lightweight-charts se come el segundo clic si es a <500 ms
      // (lo clasifica como doble-clic); el dibujo usa eventos nativos.
      expect(chartMock.subscribeClick).not.toHaveBeenCalled()
    })

    it('ancla en el hueco: fuera de los datos el tiempo queda libre', () => {
      const onProfilesChange = vi.fn()
      // Como la librería: el canal de tiempo solo responde dentro de los datos
      // (x en «segundos» alineado con las velas de 1–3 s) y se corta fuera.
      timeScaleMock.coordinateToTime.mockImplementation((x) => (x >= 10 && x <= 30 ? x / 10 : null))
      timeScaleMock.timeToCoordinate.mockImplementation((seconds) => seconds * 10)
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ tool: 'profile', onProfilesChange, onToolChange: vi.fn() }}
        />,
      )

      clickChart(10) // ancla en la primera vela (1 s → 1000 ms)
      clickChart(50) // hueco derecho: sin datos → 5000 ms

      expect(onProfilesChange).toHaveBeenCalledWith([
        { id: expect.stringMatching(/^vp\d+$/), from: 1_000, to: 5_000, toExclusive: 5_001 },
      ])
    })

    it('sin modo dibujo los clics no crean perfiles', () => {
      const onProfilesChange = vi.fn()
      render(<CandleChart window={chartWindowStub({ candles })} drawings={{ onProfilesChange }} />)

      clickChart(1)
      clickChart(3)

      expect(onProfilesChange).not.toHaveBeenCalled()
    })

    it('con el ancla puesta el crosshair dibuja la caja de previsualización', () => {
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ tool: 'profile', onProfilesChange: vi.fn() }}
        />,
      )
      const primitive = attachedPrimitive()
      const setDraft = vi.spyOn(primitive, 'setDraft')

      clickChart(1)
      fireEvent.pointerMove(chartContainer(), { clientX: 3, clientY: 100 })
      expect(setDraft).toHaveBeenLastCalledWith({ from: 1_000, to: 3_000 })

      fireEvent.pointerLeave(chartContainer())
      expect(setDraft).toHaveBeenLastCalledWith(null)
    })

    it('un clic sobre el perfil lo selecciona (la exclusividad la aplica el estado)', () => {
      const onSelectedProfileChange = vi.fn()
      const onSelectedBoxChange = vi.fn()
      timeScaleMock.timeToCoordinate.mockImplementation((seconds) => seconds * 10)
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{
            profiles: [{ id: 'vp1', from: 1_000, to: 3_000, toExclusive: 3_001 }],
            boxes: [
              { id: 'box1', from: 1_000, to: 3_000, top: 90, bottom: 60, style: DEFAULT_BOX_STYLE },
            ],
            selectedBoxId: 'box1',
            onSelectedProfileChange,
            onSelectedBoxChange,
          }}
        />,
      )
      seriesMock.created[0]?.priceToCoordinate.mockImplementation((price) => 300 - price)

      // Centro del perfil: x 10–30, y 190–220; por debajo de la caja de la
      // caja (y ≥ 210 − tolerancia), que está en la capa superior.
      fireEvent.pointerDown(chartContainer(), { clientX: 20, clientY: 195 })
      fireEvent.click(chartContainer(), { clientX: 20, clientY: 195 })

      expect(onSelectedProfileChange).toHaveBeenCalledWith('vp1')
      // La exclusividad vive en `useMarketData`: el gráfico solo reporta el golpe.
      expect(onSelectedBoxChange).not.toHaveBeenCalled()
    })

    it('arrastrar el tirador final cambia el extremo (hueco: sin imán)', () => {
      const onProfilesChange = vi.fn()
      timeScaleMock.timeToCoordinate.mockImplementation((seconds) => seconds * 10)
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{
            profiles: [{ id: 'vp1', from: 1_000, to: 3_000, toExclusive: 3_001 }],
            selectedProfileId: 'vp1',
            onProfilesChange,
          }}
        />,
      )
      seriesMock.created[0]?.priceToCoordinate.mockImplementation((price) => 300 - price)

      fireEvent.pointerDown(chartContainer(), { clientX: 30, clientY: 205 })
      fireEvent.pointerMove(chartContainer(), { clientX: 50, clientY: 205 })
      fireEvent.pointerUp(window, { clientX: 50, clientY: 205 })

      expect(onProfilesChange).toHaveBeenCalledWith([
        { id: 'vp1', from: 1_000, to: 50_000, toExclusive: 50_001 },
      ])
    })

    it('Escape deselecciona el perfil y Supr lo borra', () => {
      const onSelectedProfileChange = vi.fn()
      const onProfilesChange = vi.fn()
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{
            profiles: [{ id: 'vp1', from: 1_000, to: 3_000, toExclusive: 3_001 }],
            selectedProfileId: 'vp1',
            onSelectedProfileChange,
            onProfilesChange,
          }}
        />,
      )

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })
      expect(onSelectedProfileChange).toHaveBeenCalledWith(null)

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }))
      })
      expect(onProfilesChange).toHaveBeenCalledWith([])
      expect(onSelectedProfileChange).toHaveBeenCalledWith(null)
    })

    it('Escape cancela el ancla y desarma el modo', () => {
      const onToolChange = vi.fn()
      render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ tool: 'profile', onProfilesChange: vi.fn(), onToolChange }}
        />,
      )

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })

      expect(onToolChange).toHaveBeenCalledWith(null)
    })

    it('al desarmar y re-armar, el primer clic vuelve a anclar (estado limpio)', () => {
      const onProfilesChange = vi.fn()
      const { rerender } = render(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ tool: 'profile', onProfilesChange }}
        />,
      )
      clickChart(1) // ancla sin cerrar

      rerender(
        <CandleChart window={chartWindowStub({ candles })} drawings={{ onProfilesChange }} />,
      )
      rerender(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ tool: 'profile', onProfilesChange }}
        />,
      )
      clickChart(3)

      // Sin el reset, el ancla de 1_000 seguiría viva y este clic cerraría el rango.
      expect(onProfilesChange).not.toHaveBeenCalled()
    })

    describe('serie fina (plan frvp-lower-timeframe)', () => {
      const SPEC: VolumeProfileSpec = { id: 'vp1', from: 1_000, to: 3_000, toExclusive: 3_001 }
      /** Vela fina fuera de la rejilla del chart: su máximo (999) la delata. */
      const FINE = [
        Candle.from({ time: 1_500, open: 90, high: 999, low: 80, close: 100, volume: 42 }),
        Candle.from({ time: 2_500, open: 90, high: 110, low: 80, close: 100, volume: 42 }),
      ]

      beforeEach(() => {
        vi.spyOn(VolumeProfilePrimitive.prototype, 'setRenders')
      })

      /** Última lista de renders enviada al primitive. */
      function profileRenders(): readonly ProfileRender[] {
        return vi.mocked(VolumeProfilePrimitive.prototype.setRenders).mock.calls.at(-1)?.[0] ?? []
      }

      it('con serie fina se pinta con esa serie', () => {
        render(
          <CandleChart
            window={chartWindowStub({ candles })}
            drawings={{ profiles: [SPEC] }}
            profileSeries={new Map([['vp1', FINE]])}
          />,
        )

        expect(profileRenders()[0]?.maxPrice).toBe(999)
      })

      it('sin serie fina se sigue pintando con las velas de la ventana (fallback D7)', () => {
        render(
          <CandleChart window={chartWindowStub({ candles })} drawings={{ profiles: [SPEC] }} />,
        )

        expect(profileRenders()[0]?.maxPrice).toBe(110)
      })

      it('cambiar la temporalidad visible no cambia el render (invariante D2)', () => {
        const series = new Map([['vp1', FINE]])
        const chart = (timeframe: Timeframe) => (
          <CandleChart
            window={chartWindowStub({ candles })}
            drawings={{ profiles: [SPEC] }}
            profileSeries={series}
            timeframe={timeframe}
          />
        )

        const { rerender } = render(chart(Timeframe.HOUR))
        const hourly = profileRenders()

        rerender(chart(Timeframe.DAY))

        expect(profileRenders()).toEqual(hourly)
        expect(profileRenders()[0]?.maxPrice).toBe(999)
      })
    })
  })

  describe('Cajas dibujables', () => {
    const candles = [candle(1_000), candle(2_000), candle(3_000)]
    const BOX: ChartBox = {
      id: 'box1',
      from: 1_000,
      to: 3_000,
      top: 200,
      bottom: 100,
      style: DEFAULT_BOX_STYLE,
    }

    /** Contenedor del chart (donde se escucha el puntero). */
    function chartContainer(): Element {
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      return container as Element
    }

    /** Clic real sobre el contenedor (pointerdown + click, sin movimiento). */
    function clickChart(x: number, y: number) {
      const container = chartContainer()
      fireEvent.pointerDown(container, { clientX: x, clientY: y })
      fireEvent.click(container, { clientX: x, clientY: y })
    }

    /**
     * Render con precio bajo el puntero (`300 − y`, lineal): el precio sale de
     * `series.coordinateToPrice`, que el mock devuelve `null` por defecto. Los
     * campos de dibujo van sueltos y aquí se anidan en `drawings` (el chart los
     * agrupa en una sola prop).
     */
    function renderChart(drawings: Partial<DrawingsState> = {}) {
      const result = render(
        <CandleChart window={chartWindowStub({ candles })} drawings={drawings} />,
      )
      seriesMock.created[0]?.coordinateToPrice.mockImplementation((y) => 300 - y)
      return result
    }

    /** Coordenadas del primitive de cajas: x = segundos × 60 px, y = 300 − precio. */
    function stubBoxCoordinates() {
      timeScaleMock.timeToCoordinate.mockImplementation((seconds) => seconds * 60)
      seriesMock.created[0]?.priceToCoordinate.mockImplementation((price) => 300 - price)
    }

    function boxPrimitive(): BoxDrawingPrimitive {
      return seriesMock.created[0]?.attachPrimitive.mock.calls[1]?.[0] as BoxDrawingPrimitive
    }

    it('el primer clic ancla la esquina y el segundo cierra la caja seleccionada', () => {
      const onBoxesChange = vi.fn()
      const onSelectedBoxChange = vi.fn()
      const onToolChange = vi.fn()
      renderChart({ tool: 'box', onBoxesChange, onSelectedBoxChange, onToolChange })

      clickChart(1, 100)
      expect(onBoxesChange).not.toHaveBeenCalled()

      // Segundo clic hacia atrás y más abajo → esquinas normalizadas.
      clickChart(3, 150)
      expect(onBoxesChange).toHaveBeenCalledTimes(1)
      expect(onBoxesChange).toHaveBeenCalledWith([
        {
          id: expect.stringMatching(/^box\d+$/),
          from: 1_000,
          to: 3_000,
          top: 200,
          bottom: 150,
          style: DEFAULT_BOX_STYLE,
        },
      ])
      expect(onSelectedBoxChange).toHaveBeenCalledTimes(1)
      expect(onToolChange).toHaveBeenCalledWith(null)
    })

    it('el paneo se restaura aunque la librería fusione las opciones en el objeto vivo', () => {
      // Como lightweight-charts: options() devuelve la referencia viva y
      // applyOptions fusiona el booleano dentro de ese mismo objeto anidado.
      const handleScroll = {
        horzTouchDrag: true,
        vertTouchDrag: true,
        mouseWheel: true,
        pressedMouseMove: true,
      }
      const optionsSpy = vi
        .spyOn(chartMock, 'options')
        .mockImplementation(() => ({ handleScroll }) as never)
      const applySpy = vi.spyOn(chartMock, 'applyOptions').mockImplementation((patch: unknown) => {
        const value = (patch as { handleScroll?: boolean | typeof handleScroll }).handleScroll
        if (value === undefined) return
        Object.assign(
          handleScroll,
          typeof value === 'boolean'
            ? {
                horzTouchDrag: value,
                vertTouchDrag: value,
                mouseWheel: value,
                pressedMouseMove: value,
              }
            : value,
        )
      })

      try {
        renderChart({
          boxes: [
            { id: 'box1', from: 1_000, to: 3_000, top: 90, bottom: 60, style: DEFAULT_BOX_STYLE },
          ],
          selectedBoxId: 'box1',
          onBoxesChange: vi.fn(),
          onToolChange: vi.fn(),
        })
        stubBoxCoordinates()

        fireEvent.pointerDown(chartContainer(), { clientX: 180, clientY: 225 })
        fireEvent.pointerMove(chartContainer(), { clientX: 240, clientY: 225 })
        fireEvent.pointerUp(window, { clientX: 240, clientY: 225 })

        expect(handleScroll.horzTouchDrag).toBe(true)
        expect(handleScroll.mouseWheel).toBe(true)
      } finally {
        optionsSpy.mockRestore()
        applySpy.mockRestore()
      }
    })

    it('una caja puede cerrarse en el hueco (más allá de la última vela)', () => {
      const onBoxesChange = vi.fn()
      const onSelectedBoxChange = vi.fn()
      renderChart({ tool: 'box', onBoxesChange, onSelectedBoxChange })
      timeScaleMock.coordinateToTime.mockImplementation((x) => (x >= 10 && x <= 30 ? x / 10 : null))
      timeScaleMock.timeToCoordinate.mockImplementation((seconds) => seconds * 10)

      clickChart(10, 100)
      clickChart(50, 100)

      expect(onBoxesChange).toHaveBeenCalledWith([
        expect.objectContaining({ from: 1_000, to: 5_000 }),
      ])
    })

    it('arrastrar el tirador derecho cambia el ancho y deja intacta la altura', () => {
      const onBoxesChange = vi.fn()
      const onToolChange = vi.fn()
      renderChart({
        boxes: [
          { id: 'box1', from: 1_000, to: 3_000, top: 90, bottom: 60, style: DEFAULT_BOX_STYLE },
        ],
        selectedBoxId: 'box1',
        onBoxesChange,
        onToolChange,
      })
      stubBoxCoordinates()

      // Tirador derecho: centro en (180, 225) con la escala del helper.
      fireEvent.pointerDown(chartContainer(), { clientX: 180, clientY: 225 })
      fireEvent.pointerMove(chartContainer(), { clientX: 240, clientY: 225 })
      fireEvent.pointerUp(window, { clientX: 240, clientY: 225 })

      expect(onBoxesChange).toHaveBeenCalledWith([
        { id: 'box1', from: 1_000, to: 240_000, top: 90, bottom: 60, style: DEFAULT_BOX_STYLE },
      ])
      // D7: el paneo está apagado durante el arrastre y se restaura al soltar.
      expect(chartMock.applyOptions).toHaveBeenCalledWith({ handleScroll: false })
      expect(chartMock.applyOptions).toHaveBeenCalledWith({ handleScroll: true })
      expect(onToolChange).not.toHaveBeenCalled()
    })

    it('la escala con hueco llega al primitive: una caja fuera de datos se golpea', () => {
      renderChart({
        boxes: [
          { id: 'box1', from: 1_000, to: 5_000, top: 100, bottom: 90, style: DEFAULT_BOX_STYLE },
        ],
      })
      // Como la librería: el canal solo convierte tiempos de vela (1–3 s).
      timeScaleMock.timeToCoordinate.mockImplementation((seconds) =>
        seconds >= 1 && seconds <= 3 ? seconds * 10 : null,
      )
      seriesMock.created[0]?.priceToCoordinate.mockImplementation((price) => 300 - price)

      expect(boxPrimitive().hitTest(30, 205)).not.toBeNull()
    })

    it('las cajas nuevas usan el estilo por defecto recibido por props', () => {
      const onBoxesChange = vi.fn()
      const style = { fill: '#ef5350', fillOpacity: 0.5, stroke: '#26a69a', strokeOpacity: 0.25 }
      renderChart({ tool: 'box', boxStyle: style, onBoxesChange })

      clickChart(1, 100)
      clickChart(2, 120)

      expect(onBoxesChange.mock.calls[0]?.[0]).toMatchObject([{ style }])
    })

    it('sin modo armado el clic selecciona la caja que hay debajo (o deselecciona)', () => {
      const onSelectedBoxChange = vi.fn()
      const onBoxesChange = vi.fn()
      renderChart({ boxes: [BOX], onSelectedBoxChange, onBoxesChange })
      stubBoxCoordinates()

      clickChart(100, 150)
      expect(onSelectedBoxChange).toHaveBeenLastCalledWith('box1')

      clickChart(400, 400)
      expect(onSelectedBoxChange).toHaveBeenLastCalledWith(null)
      expect(onBoxesChange).not.toHaveBeenCalled()
    })

    it('la caja en curso sigue al puntero como previsualización', () => {
      renderChart({ tool: 'box', onBoxesChange: vi.fn() })
      const setDraft = vi.spyOn(boxPrimitive(), 'setDraft')

      clickChart(1, 100)
      fireEvent.pointerMove(chartContainer(), { clientX: 3, clientY: 150 })
      expect(setDraft).toHaveBeenLastCalledWith({
        geometry: { from: 1_000, to: 3_000, top: 200, bottom: 150 },
        style: DEFAULT_BOX_STYLE,
      })

      fireEvent.pointerLeave(chartContainer())
      expect(setDraft).toHaveBeenLastCalledWith(null)
    })

    it('las cajas y la selección de las props llegan a la primitive', () => {
      const { rerender } = renderChart({ boxes: [BOX], selectedBoxId: 'box1' })
      const setBoxes = vi.spyOn(boxPrimitive(), 'setBoxes')
      const setSelected = vi.spyOn(boxPrimitive(), 'setSelected')

      rerender(
        <CandleChart
          window={chartWindowStub({ candles })}
          drawings={{ boxes: [], selectedBoxId: null }}
        />,
      )

      expect(setBoxes).toHaveBeenCalledWith([])
      expect(setSelected).toHaveBeenCalledWith(null)
    })

    it('Escape desarma el modo caja', () => {
      const onToolChange = vi.fn()
      renderChart({ tool: 'box', onToolChange })

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })

      expect(onToolChange).toHaveBeenCalledWith(null)
    })

    it('Escape deselecciona cuando no hay modo armado', () => {
      const onSelectedBoxChange = vi.fn()
      renderChart({ boxes: [BOX], selectedBoxId: 'box1', onSelectedBoxChange })

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })

      expect(onSelectedBoxChange).toHaveBeenCalledWith(null)
    })

    it('Supr borra la caja seleccionada y la deselecciona', () => {
      const onBoxesChange = vi.fn()
      const onSelectedBoxChange = vi.fn()
      renderChart({
        boxes: [BOX],
        selectedBoxId: 'box1',
        onBoxesChange,
        onSelectedBoxChange,
      })

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }))
      })

      expect(onBoxesChange).toHaveBeenCalledWith([])
      expect(onSelectedBoxChange).toHaveBeenCalledWith(null)
    })

    it('escribir en un campo del panel no borra la caja seleccionada', () => {
      const onBoxesChange = vi.fn()
      renderChart({ boxes: [BOX], selectedBoxId: 'box1', onBoxesChange })
      const input = document.createElement('input')
      document.body.append(input)

      fireEvent.keyDown(input, { key: 'Delete' })
      input.remove()

      expect(onBoxesChange).not.toHaveBeenCalled()
    })

    describe('cajas de posición', () => {
      /** Entrada 200 con las velas del fixture (low 80, high 110, última 3_000). */
      const position = (kind: 'long' | 'short') =>
        createPositionBox({
          kind,
          time: 1_000,
          entry: 200,
          visibleLow: 80,
          visibleHigh: 110,
          lastTime: 3_000,
          style: DEFAULT_BOX_STYLE,
        })

      it('un clic crea una long: stop en el mínimo visible y target a 1:1', () => {
        const onBoxesChange = vi.fn()
        const onToolChange = vi.fn()
        renderChart({ tool: 'long', onBoxesChange, onToolChange, onSelectedBoxChange: vi.fn() })

        clickChart(1, 100) // precio = 300 − 100 = 200

        expect(onBoxesChange).toHaveBeenCalledWith([
          expect.objectContaining({
            kind: 'long',
            entry: 200,
            stop: 80,
            target: 320,
            from: 1_000,
            to: 3_000,
          }),
        ])
        expect(onToolChange).toHaveBeenCalledWith(null) // se desarma al crear
      })

      it('short: stop por encima de la entrada y target a 1:1 por debajo', () => {
        const onBoxesChange = vi.fn()
        renderChart({ tool: 'short', onBoxesChange, onToolChange: vi.fn() })

        clickChart(1, 100)

        expect(onBoxesChange).toHaveBeenCalledWith([
          expect.objectContaining({ kind: 'short', entry: 200, stop: 230, target: 170 }),
        ])
      })

      it('arrastrar el tirador de stop mueve solo ese nivel', () => {
        const onBoxesChange = vi.fn()
        const box = position('long') // stop 80 → y220; target 320 → y−20
        renderChart({ boxes: [box], selectedBoxId: box.id, onBoxesChange })
        stubBoxCoordinates()

        // Centro de la caja (x 60–180) sobre la línea del stop (y220).
        fireEvent.pointerDown(chartContainer(), { clientX: 120, clientY: 220 })
        fireEvent.pointerMove(chartContainer(), { clientX: 120, clientY: 250 })
        fireEvent.pointerUp(window, { clientX: 120, clientY: 250 })

        expect(onBoxesChange).toHaveBeenCalledWith([
          expect.objectContaining({ entry: 200, stop: 50, target: 320, top: 320, bottom: 50 }),
        ])
      })
    })
  })

  describe('precio actual (línea punteada)', () => {
    it('se crea en el cierre de la última vela con su etiqueta en el eje', () => {
      render(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000, 100), candle(2_000, 120)] })}
        />,
      )

      const [candleSeries] = seriesMock.created
      expect(candleSeries?.createPriceLine).toHaveBeenCalledTimes(1)
      expect(candleSeries?.createPriceLine.mock.calls[0]?.[0]).toMatchObject({
        price: 120,
        lineStyle: 1, // LineStyle.Dotted
        axisLabelVisible: true,
        color: '#26a69a', // última vela alcista (cierra por encima de la apertura)
      })
    })

    it('sigue al último cierre y se retira cuando no hay velas', () => {
      const { rerender } = render(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000, 100), candle(2_000, 120)] })}
        />,
      )
      const [candleSeries] = seriesMock.created
      const line = candleSeries?.createPriceLine.mock.results[0]?.value

      rerender(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000, 100), candle(2_000, 90)] })}
        />,
      )
      expect(line?.applyOptions).toHaveBeenCalledWith(
        expect.objectContaining({ price: 90, color: '#ef5350' }), // cierra a la baja
      )

      rerender(<CandleChart window={chartWindowStub()} />)
      expect(candleSeries?.removePriceLine).toHaveBeenCalledWith(line)
    })
  })

  describe('zoom vertical con la rueda en el eje de precios', () => {
    /** Rect de500 px: la banda del eje (70 px) empieza en430. */
    function renderWithRect(): HTMLElement {
      render(<CandleChart window={chartWindowStub({ candles: [candle(1_000)] })} />)
      const canvas = document.querySelector('.candle-chart__canvas')
      expect(canvas).not.toBeNull()
      vi.spyOn(canvas as HTMLElement, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 500,
        bottom: 300,
        width: 500,
        height: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      })
      priceScaleMock.getVisibleRange.mockReturnValue({ from: 0, to: 100 })
      return canvas as HTMLElement
    }

    function wheel(container: HTMLElement, init: WheelEventInit) {
      const event = new WheelEvent('wheel', { cancelable: true, bubbles: true, ...init })
      container.dispatchEvent(event)
      return event
    }

    it('la rueda sobre la banda escala precios (zoom vertical) y corta la de la librería', () => {
      const container = renderWithRect()

      const event = wheel(container, { clientX: 460, deltaY: -100 })

      // Rango 0–100 anclado al centro (coordinateToPrice del mock → null).
      expect(priceScaleMock.setVisibleRange).toHaveBeenCalledWith({ from: 5, to: 95 })
      expect(event.defaultPrevented).toBe(true)
      // Sin paneles (mock): el destino es el eje del panel 0 (velas).
      expect(chartMock.priceScale).toHaveBeenCalledWith('right', 0)
    })

    it('la rueda fuera de la banda no toca la escala de precios', () => {
      const container = renderWithRect()

      const event = wheel(container, { clientX: 100, deltaY: -100 })

      expect(priceScaleMock.setVisibleRange).not.toHaveBeenCalled()
      expect(event.defaultPrevented).toBe(false)
    })
  })

  describe('alertas de precio (plan price-alerts, D6/D8)', () => {
    const ACTIVE = PriceAlert.of(110, 'alert1', 1_000)
    const FIRED = PriceAlert.of(95, 'alert2', 1_000).triggered(2_000)

    function renderAlerts(alerts: readonly PriceAlert[], onAlertAdd = vi.fn()) {
      render(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000)] })}
          alerts={alerts}
          onAlertAdd={onAlertAdd}
        />,
      )
      return { onAlertAdd }
    }

    function canvas(): HTMLElement {
      const container = document.querySelector('.candle-chart__canvas')
      expect(container).not.toBeNull()
      return container as HTMLElement
    }

    function rightClick(): MouseEvent {
      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 5,
        clientY: 100,
      })
      // `fireEvent` (no `dispatchEvent` crudo): envuelve en `act` para que el
      // render del menú se aplique antes de las aserciones.
      fireEvent(canvas(), event)
      return event
    }

    it('el clic derecho suprime el menú nativo y abre el del precio del cursor', () => {
      const { onAlertAdd } = renderAlerts([])
      seriesMock.created[0]?.coordinateToPrice.mockImplementation(() => 45_000)

      const event = rightClick()

      expect(event.defaultPrevented).toBe(true)
      const item = screen.getByRole('menuitem')
      expect(item).toHaveTextContent('Añadir alerta al precio')

      fireEvent.click(item)
      expect(onAlertAdd).toHaveBeenCalledWith(45_000)
      expect(screen.queryByTestId('alert-context-menu')).not.toBeInTheDocument()
    })

    it('sin precio bajo el cursor no se abre el menú', () => {
      // coordinateToPrice del mock → null por defecto (fuera del rango).
      renderAlerts([])

      const event = rightClick()

      expect(event.defaultPrevented).toBe(true) // el nativo sí se suprime
      expect(screen.queryByTestId('alert-context-menu')).not.toBeInTheDocument()
    })

    it('sin onAlertAdd no se toca el menú nativo', () => {
      render(
        <CandleChart window={chartWindowStub({ candles: [candle(1_000)] })} alerts={[ACTIVE]} />,
      )

      const event = rightClick()

      expect(event.defaultPrevented).toBe(false)
      expect(screen.queryByTestId('alert-context-menu')).not.toBeInTheDocument()
    })

    it('pinta una línea por alerta activa y ninguna por las disparadas (D8)', () => {
      renderAlerts([ACTIVE, FIRED])

      const [candleSeries] = seriesMock.created
      // createPriceLine: la del último cierre (price 100) + la alerta (110).
      const alertCalls = (candleSeries?.createPriceLine.mock.calls ?? []).filter(
        ([options]) => (options as { price: number }).price === 110,
      )
      expect(alertCalls).toHaveLength(1)
      expect(alertCalls[0]?.[0]).toMatchObject({
        price: 110,
        lineStyle: 2, // LineStyle.Dashed
        axisLabelVisible: true,
        color: '#ffeb3b',
      })
      const withoutFired = (candleSeries?.createPriceLine.mock.calls ?? []).filter(
        ([options]) => (options as { price: number }).price === 95,
      )
      expect(withoutFired).toHaveLength(0)
    })

    it('al dispararse la alerta se retira su línea', () => {
      const { rerender } = render(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000)] })}
          alerts={[ACTIVE]}
          onAlertAdd={vi.fn()}
        />,
      )
      const [candleSeries] = seriesMock.created
      const alertLine = candleSeries?.createPriceLine.mock.results[1]?.value // [0] = último cierre

      rerender(
        <CandleChart
          window={chartWindowStub({ candles: [candle(1_000)] })}
          alerts={[ACTIVE.triggered(3_000)]}
          onAlertAdd={vi.fn()}
        />,
      )

      expect(candleSeries?.removePriceLine).toHaveBeenCalledWith(alertLine)
    })
  })

  // Plan `candle-close-countdown-plan.md`: D1/D2/D3/D4/D5.
  describe('contador de cierre de vela', () => {
    const ALIGNED = 1_700_002_800_000 // frontera de hora (rejilla alineada)

    afterEach(() => {
      vi.useRealTimers()
    })

    /** Monta con reloj de sistema en la frontera de hora y fake timers. */
    function renderCountdown(
      options: { timeframe?: Timeframe | null; candles?: readonly Candle[] } = {},
    ) {
      vi.useFakeTimers()
      vi.setSystemTime(ALIGNED)
      // Por defecto hay timeframe (1h); `null` simula la vista sin contador (D5).
      const timeframe =
        options.timeframe === null ? undefined : (options.timeframe ?? Timeframe.HOUR)
      const utils = render(
        <CandleChart
          window={chartWindowStub({ candles: options.candles ?? [candle(ALIGNED, 100)] })}
          timeframe={timeframe}
        />,
      )
      const series = seriesMock.created[0]!
      return { ...utils, series }
    }

    it('muestra el chip junto al precio: posición, color y formato (D1/D6)', () => {
      const { series } = renderCountdown()
      series.priceToCoordinate.mockReturnValue(75)

      // El render inicial no conocía la coordenada: el tick de1 s recalcula (D4).
      act(() => {
        vi.advanceTimersByTime(1000)
      })

      const chip = screen.getByTestId('candle-close-countdown')
      // Frontera de hora del reloj −1 s ⇒59:59 (D2/D3).
      expect(chip).toHaveTextContent('59:59')
      expect(chip).toHaveStyle({ top: '75px', right: '74px' }) // eje del mock (70) +4
      expect(chip).toHaveStyle({ backgroundColor: CHART_COLORS.up }) // cierre100 > apertura90
    })

    it('decrece un segundo por tick (D4)', () => {
      const { series } = renderCountdown()
      series.priceToCoordinate.mockReturnValue(75)

      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(screen.getByTestId('candle-close-countdown')).toHaveTextContent('59:59')

      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(screen.getByTestId('candle-close-countdown')).toHaveTextContent('59:58')
    })

    it('sin timeframe no aparece (D5)', () => {
      renderCountdown({ timeframe: null })

      expect(screen.queryByTestId('candle-close-countdown')).not.toBeInTheDocument()
    })

    it('sin velas no aparece', () => {
      renderCountdown({ candles: [] })
      act(() => {
        vi.advanceTimersByTime(1000)
      })

      expect(screen.queryByTestId('candle-close-countdown')).not.toBeInTheDocument()
    })

    it('sin coordenada (precio fuera de vista) el chip está oculto (D1)', () => {
      renderCountdown() // priceToCoordinate ⇒ null por defecto
      act(() => {
        vi.advanceTimersByTime(1000)
      })

      expect(screen.queryByTestId('candle-close-countdown')).not.toBeInTheDocument()
    })

    it('se recalcula al cambiar el rango de la ventana (D4)', () => {
      const { series, rerender } = renderCountdown()
      series.priceToCoordinate.mockReturnValue(75)
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(screen.getByTestId('candle-close-countdown')).toBeInTheDocument()
      const before = series.priceToCoordinate.mock.calls.length

      rerender(
        <CandleChart
          window={chartWindowStub({
            candles: [candle(ALIGNED, 100)],
            range: { from: 1_000, to: 5_000 },
          })}
          timeframe={Timeframe.HOUR}
        />,
      )

      expect(series.priceToCoordinate.mock.calls.length).toBeGreaterThan(before)
    })
  })
})
