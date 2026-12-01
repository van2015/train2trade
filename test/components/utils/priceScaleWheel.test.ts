import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IChartApi, ISeriesApi } from 'lightweight-charts'
import { bindPriceScaleWheel } from '@/components/utils/priceScaleWheel'

interface SetupOptions {
  /** Ancho de la banda del eje (70 por defecto). */
  axisWidth?: number
  /** Rango visible de precios (null por defecto: sin escala utilizable). */
  range?: { from: number; to: number } | null
  /** Ancho del contenedor (500 por defecto → el eje empieza en 430). */
  rectWidth?: number
  /** Precio bajo el puntero (ancla del zoom); null por defecto → centro. */
  coordinateToPrice?: () => number | null
}

function setup({
  axisWidth = 70,
  range = { from: 0, to: 100 },
  rectWidth = 500,
  coordinateToPrice = () => null,
}: SetupOptions = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: rectWidth,
    bottom: 300,
    width: rectWidth,
    height: 300,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })

  const setVisibleRange = vi.fn()
  const priceScale = {
    width: () => axisWidth,
    getVisibleRange: () => range,
    setVisibleRange,
    setAutoScale: vi.fn(),
  }
  const chart = {
    priceScale: vi.fn(() => priceScale),
    panes: vi.fn(() => []),
  } as unknown as IChartApi
  const series = { coordinateToPrice } as unknown as ISeriesApi<'Candlestick'>
  const unbind = bindPriceScaleWheel(container, chart, series)

  const wheel = (init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { cancelable: true, bubbles: true, ...init })
    container.dispatchEvent(event)
    return event
  }
  return { wheel, priceScale, setVisibleRange, unbind, container }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('bindPriceScaleWheel', () => {
  it('la rueda sobre la banda del eje hace zoom vertical (no horizontal)', () => {
    const { wheel, setVisibleRange } = setup()

    const event = wheel({ clientX: 460, deltaY: -100 }) // dentro del eje (430–500)

    // Rango 0–100, ancla al centro:10 % por muesca hacia dentro (subir = zoom in).
    expect(setVisibleRange).toHaveBeenCalledWith({ from: 5, to: 95 })
    expect(event.defaultPrevented).toBe(true)
  })

  it('bajar la rueda amplía el rango (zoom out), como en el eje de tiempo', () => {
    const { wheel, setVisibleRange } = setup()

    wheel({ clientX: 460, deltaY: 100 })

    expect(setVisibleRange).toHaveBeenCalledWith({
      from: expect.closeTo(-5, 9),
      to: expect.closeTo(105, 9),
    })
  })

  it('ancla el zoom en el precio bajo el cursor cuando hay escala', () => {
    const { wheel, setVisibleRange } = setup({ coordinateToPrice: () => 40 })

    wheel({ clientX: 460, clientY: 100, deltaY: -100 })

    // Ancla40 (no el centro): el tramo bajo el cursor se conserva.
    expect(setVisibleRange).toHaveBeenCalledWith({ from: 4, to: 94 })
  })

  it('fuera de la banda no toca la escala de precios (la librería hace su zoom)', () => {
    const { wheel, setVisibleRange } = setup()

    const event = wheel({ clientX: 100, deltaY: -100 })

    expect(setVisibleRange).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('una rueda puramente horizontal (deltaY 0) no se intercepta', () => {
    const { wheel, setVisibleRange } = setup()

    const event = wheel({ clientX: 460, deltaY: 0, deltaX: 50 })

    expect(setVisibleRange).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('sin ancho de eje (oculto) no intercepta', () => {
    const { wheel, setVisibleRange } = setup({ axisWidth: 0 })

    const event = wheel({ clientX: 460, deltaY: -100 })

    expect(setVisibleRange).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('con la banda delante pero sin rango visible corta la rueda sin escalar', () => {
    const { wheel, setVisibleRange } = setup({ range: null })

    const event = wheel({ clientX: 460, deltaY: -100 })

    expect(event.defaultPrevented).toBe(true)
    expect(setVisibleRange).not.toHaveBeenCalled()
  })

  it('normaliza deltaMode línea (una rueda de Firefox ≈ una muesca)', () => {
    const { wheel, setVisibleRange } = setup()

    wheel({ clientX: 460, deltaY: 3, deltaMode: 1 })

    // 32 × 3 / 100 ≈ 0.96 pasos → factor ≈ 1.096 sobre0–100 anclados al centro.
    expect(setVisibleRange).toHaveBeenCalledWith({
      from: expect.closeTo(-4.8, 9),
      to: expect.closeTo(104.8, 9),
    })
  })

  it('al desvincular la rueda vuelve a ser de la librería', () => {
    const { wheel, setVisibleRange, unbind } = setup()

    unbind()
    const event = wheel({ clientX: 460, deltaY: -100 })

    expect(setVisibleRange).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('bindPriceScaleWheel con paneles (velas y RSI)', () => {
  /** Panel 0: velas (0–200); panel 1: RSI (200–300). Cada uno con su eje. */
  function setupPanes() {
    const container = document.createElement('div')
    document.body.append(container)
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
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

    const priceZoom = vi.fn()
    const rsiZoom = vi.fn()
    const scaleOf = (zoom: ReturnType<typeof vi.fn>) => ({
      width: () => 70,
      getVisibleRange: () => ({ from: 0, to: 100 }),
      setVisibleRange: zoom,
      setAutoScale: vi.fn(),
    })
    const priceScale = scaleOf(priceZoom)
    const rsiScale = scaleOf(rsiZoom)
    // Solo devuelve ancla en la y correcta del panel (50): un offset erróneo
    // (p. ej. la y del chart) devolvería null y anclaría en el centro.
    const rsiSeries = { coordinateToPrice: vi.fn((y: number) => (y === 50 ? 25 : null)) }

    const panes = [
      {
        getHeight: () => 200,
        getSeries: () => [{ coordinateToPrice: () => null }],
        priceScale: () => priceScale,
      },
      { getHeight: () => 100, getSeries: () => [rsiSeries], priceScale: () => rsiScale },
    ]
    const chart = {
      panes: () => panes,
      priceScale: vi.fn((_id: string, paneIndex = 0) => (paneIndex === 1 ? rsiScale : priceScale)),
    }
    const fallback = { coordinateToPrice: () => null } as unknown as ISeriesApi<'Candlestick'>
    const unbind = bindPriceScaleWheel(container, chart as unknown as IChartApi, fallback)

    const wheel = (init: WheelEventInit) => {
      const event = new WheelEvent('wheel', { cancelable: true, bubbles: true, ...init })
      container.dispatchEvent(event)
      return event
    }
    return { wheel, chart, priceZoom, rsiZoom, rsiSeries, unbind }
  }

  it('la rueda junto al eje del RSI escala el panel del RSI, no el de velas', () => {
    const { wheel, chart, priceZoom, rsiZoom, rsiSeries } = setupPanes()

    wheel({ clientX: 460, clientY: 250, deltaY: -100 }) // y250 → panel 1 (200–300)

    expect(chart.priceScale).toHaveBeenCalledWith('right', 1)
    // La y llega relativa al panel (250 − 200 px del panel de velas): en el
    // espacio del panel de la serie. Pasarla del chart desplazaría el ancla y
    // el zoom saldría como scroll + zoom.
    expect(rsiSeries.coordinateToPrice).toHaveBeenCalledWith(50)
    expect(rsiZoom).toHaveBeenCalledWith({
      from: expect.closeTo(2.5, 9),
      to: expect.closeTo(92.5, 9),
    })
    expect(priceZoom).not.toHaveBeenCalled()
  })

  it('la rueda junto al eje de precios escala el panel de velas', () => {
    const { wheel, chart, priceZoom, rsiZoom } = setupPanes()

    wheel({ clientX: 460, clientY: 100, deltaY: -100 }) // y100 → panel 0 (0–200)

    expect(chart.priceScale).toHaveBeenCalledWith('right', 0)
    expect(priceZoom).toHaveBeenCalledWith({ from: 5, to: 95 })
    expect(rsiZoom).not.toHaveBeenCalled()
  })

  it('bajo el último panel (sobre el eje de tiempo) se queda en el último', () => {
    const { wheel, chart, priceZoom, rsiZoom } = setupPanes()

    wheel({ clientX: 460, clientY: 400, deltaY: -100 }) // más allá de los300 px de panel

    expect(chart.priceScale).toHaveBeenCalledWith('right', 1)
    expect(rsiZoom).toHaveBeenCalled()
    expect(priceZoom).not.toHaveBeenCalled()
  })
})
