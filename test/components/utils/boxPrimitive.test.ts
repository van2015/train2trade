import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CHART_COLORS } from '@/components/utils/chartColors'
import type { IPrimitivePaneRenderer } from 'lightweight-charts'
import { DEFAULT_BOX_STYLE, createPositionBox, type ChartBox } from '@/components/utils/boxDrawing'
import { BOX_HANDLE_PX, type BoxCoordinates } from '@/components/utils/boxCoordinates'
import {
  BoxDrawingPrimitive,
  layoutHandles,
  layoutBox,
  layoutPosition,
  layoutDraft,
  layoutSelection,
  withAlpha,
  type BoxFillShape,
  type BoxShape,
  type BoxStrokeShape,
} from '@/components/utils/boxPrimitive'
import { chartMock, seriesMock, type SeriesMock } from '../../support/lightweightChartsMock'
import { profileTime as time } from '../../support/candles'

type DrawTarget = Parameters<IPrimitivePaneRenderer['draw']>[0]
type AttachedParams = Parameters<BoxDrawingPrimitive['attached']>[0]

/** Conversión lineal: 60 px por vela y `300 − precio` (panel de 300 px). */
const coords: BoxCoordinates = {
  timeToX: (ms) => ((ms - time(0)) / 60_000) * 60,
  priceToY: (price) => 300 - price,
}

const BOX: ChartBox = {
  id: 'box1',
  from: time(0),
  to: time(2),
  top: 90,
  bottom: 60,
  style: { fill: '#2962ff', fillOpacity: 0.25, stroke: '#ef5350', strokeOpacity: 0.5 },
}

function fills(shapes: readonly BoxShape[]): BoxFillShape[] {
  return shapes.filter((shape): shape is BoxFillShape => shape.kind === 'fill')
}

function strokes(shapes: readonly BoxShape[]): BoxStrokeShape[] {
  return shapes.filter((shape): shape is BoxStrokeShape => shape.kind === 'stroke')
}

/** Serie simulada del primitive (una instancia nueva por test). */
let series: SeriesMock

function attach(primitive: BoxDrawingPrimitive) {
  const requestUpdate = vi.fn()
  primitive.attached({ chart: chartMock, series, requestUpdate } as unknown as AttachedParams)
  return requestUpdate
}

function fakeTarget() {
  const context = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    setLineDash: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  }
  const target = {
    useMediaCoordinateSpace: (callback: (scope: unknown) => unknown) =>
      callback({ context, mediaSize: { width: 500, height: 300 } }),
  }
  return { context, target: target as unknown as DrawTarget }
}

function attachCoordinates() {
  // El primitive convierte ms → segundos antes de consultar al chart.
  chartMock.timeScaleMock.timeToCoordinate.mockImplementation(
    (seconds) => ((seconds * 1000 - time(0)) / 60_000) * 60,
  )
  series.priceToCoordinate.mockImplementation((price) => 300 - price)
}

beforeEach(() => {
  vi.clearAllMocks()
  chartMock.timeScaleMock.timeToCoordinate.mockReturnValue(null)
  series = seriesMock.make()
  series.priceToCoordinate.mockReturnValue(null)
})

describe('withAlpha', () => {
  it('compone el color hex con la opacidad', () => {
    expect(withAlpha('#2962ff', 0.5)).toBe('rgba(41, 98, 255, 0.5)')
    expect(withAlpha('#000000', 0)).toBe('rgba(0, 0, 0, 0)')
  })

  it('expande el hex corto y deja tal cual lo que no es color', () => {
    expect(withAlpha('#f00', 1)).toBe('rgba(255, 0, 0, 1)')
    expect(withAlpha('blanco', 0.5)).toBe('blanco')
    expect(withAlpha('#12345', 0.5)).toBe('#12345')
  })
})

describe('layoutBox', () => {
  it('pinta interior y contorno en ese orden, cada uno con su color y opacidad', () => {
    const shapes = layoutBox(BOX, coords)

    expect(fills(shapes)).toEqual([
      {
        kind: 'fill',
        rect: { x: 0, y: 210, width: 120, height: 30 },
        color: 'rgba(41, 98, 255, 0.25)',
      },
    ])
    expect(strokes(shapes)).toEqual([
      {
        kind: 'stroke',
        rect: { x: 0, y: 210, width: 120, height: 30 },
        color: 'rgba(239, 83, 80, 0.5)',
        lineWidth: 1,
      },
    ])
  })

  it('calla si el chart no conoce el tiempo o el precio', () => {
    expect(layoutBox(BOX, { ...coords, timeToX: () => null })).toEqual([])
    expect(layoutBox(BOX, { ...coords, priceToY: () => null })).toEqual([])
  })
})

describe('layoutDraft', () => {
  it('usa el estilo dado y marca el contorno como discontinuo', () => {
    const shapes = layoutDraft({ geometry: BOX, style: DEFAULT_BOX_STYLE }, coords)

    expect(fills(shapes)).toHaveLength(1)
    expect(strokes(shapes)[0]).toMatchObject({
      dashed: true,
      color: withAlpha(DEFAULT_BOX_STYLE.stroke, 1),
    })
  })
})

describe('layoutSelection', () => {
  it('rodea la caja con un marco de acento un poco más grande', () => {
    expect(layoutSelection(BOX, coords)).toEqual([
      {
        kind: 'stroke',
        rect: { x: -2, y: 208, width: 124, height: 34 },
        color: CHART_COLORS.boxSelection,
        lineWidth: 1,
      },
    ])
  })

  it('calla si la caja no tiene coordenadas', () => {
    expect(layoutSelection(BOX, { ...coords, priceToY: () => null })).toEqual([])
  })
})

describe('BoxDrawingPrimitive', () => {
  it('sin contenido no hay renderer', () => {
    const primitive = new BoxDrawingPrimitive()

    expect(primitive.paneViews()[0]?.renderer()).toBeNull()
  })

  it('la vista es estable, está en la capa superior y pinta al haber contenido', () => {
    const primitive = new BoxDrawingPrimitive()
    const requestUpdate = attach(primitive)

    expect(primitive.paneViews()[0]).toBe(primitive.paneViews()[0])
    expect(primitive.paneViews()[0]?.zOrder?.()).toBe('top')

    primitive.setBoxes([BOX])
    expect(requestUpdate).toHaveBeenCalledTimes(1)
    expect(primitive.paneViews()[0]?.renderer()).not.toBeNull()

    primitive.setDraft({ geometry: BOX, style: DEFAULT_BOX_STYLE })
    expect(requestUpdate).toHaveBeenCalledTimes(2)

    primitive.setBoxes([])
    primitive.setDraft(null)
    expect(primitive.paneViews()[0]?.renderer()).toBeNull()
  })

  it('setSelected pide redibujo aunque la lista no cambie', () => {
    const primitive = new BoxDrawingPrimitive()
    const requestUpdate = attach(primitive)
    primitive.setBoxes([BOX])

    primitive.setSelected('box1')
    primitive.setSelected(null)

    expect(requestUpdate).toHaveBeenCalledTimes(3)
  })

  it('al desadjuntar deja de pintar y de detectar clics', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([BOX])
    primitive.detached()
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).not.toHaveBeenCalled()
    expect(primitive.hitTest(10, 220)).toBeNull()
  })

  it('pinta interior, contorno y marco de selección con las coordenadas del chart', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([{ ...BOX, style: { ...BOX.style, fillOpacity: 1 } }])
    primitive.setSelected('box1')
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)

    // Los tiempos se convierten a segundos antes de consultarse al chart.
    expect(chartMock.timeScaleMock.timeToCoordinate).toHaveBeenCalledWith(time(0) / 1000)
    expect(context.fillRect).toHaveBeenCalledWith(0, 210, 120, 30)
    // contorno de la caja + marco de selección + 8 tiradores (no discontinuos).
    expect(context.strokeRect).toHaveBeenCalledTimes(10)
    expect(context.setLineDash).toHaveBeenCalledWith([])
  })

  it('mezcla cajas colocadas, la caja en curso y la selección en un pintado', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([BOX])
    primitive.setDraft({
      geometry: { ...BOX, from: time(3), to: time(4) },
      style: DEFAULT_BOX_STYLE,
    })
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).toHaveBeenCalledTimes(2)
    expect(context.strokeRect).toHaveBeenCalledTimes(2)
    expect(context.setLineDash).toHaveBeenLastCalledWith([])
  })

  describe('hitTest', () => {
    it('devuelve la caja bajo el puntero con su id y la capa superior', () => {
      const primitive = new BoxDrawingPrimitive()
      attach(primitive)
      attachCoordinates()
      primitive.setBoxes([BOX])

      expect(primitive.hitTest(10, 220)).toEqual({
        externalId: 'box1',
        zOrder: 'top',
        cursorStyle: 'pointer',
        hitTestPriority: 0,
      })
      expect(primitive.hitTest(400, 400)).toBeNull()
    })

    it('con solape gana la última caja de la lista', () => {
      const primitive = new BoxDrawingPrimitive()
      attach(primitive)
      attachCoordinates()
      primitive.setBoxes([BOX, { ...BOX, id: 'box2', from: time(1), to: time(3) }])

      expect(primitive.hitTest(130, 220)?.externalId).toBe('box2')
    })

    it('una caja que el chart no conoce no intercepta clics', () => {
      const primitive = new BoxDrawingPrimitive()
      attach(primitive)
      primitive.setBoxes([BOX])

      expect(primitive.hitTest(10, 220)).toBeNull()
    })
  })
})

describe('escala con hueco', () => {
  it('con la escala, una caja fuera de datos se pinta y se golpea', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    // El canal del chart no sabe qué está más allá de time(3); la escala sí.
    primitive.setScale({
      timeToX: (ms) => (ms === time(3) ? 200 : ((ms - time(0)) / 60_000) * 60),
      xToTime: () => null,
      priceToY: (price) => 300 - price,
      yToPrice: () => null,
      timeAtIndex: () => null, // solo lo usa el viewport del chart
    })
    primitive.setBoxes([{ ...BOX, to: time(3) }])

    const { context, target } = fakeTarget()
    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).toHaveBeenCalled()
    expect(primitive.hitTest(150, 220)?.externalId).toBe('box1')
  })
})

describe('layoutHandles', () => {
  it('pinta los ocho tiradores centrados en sus puntos', () => {
    const shapes = layoutHandles({ x: 0, y: 0, width: 100, height: 50 })
    const fills = shapes.filter((shape) => shape.kind === 'fill')

    expect(fills).toHaveLength(8)
    expect(fills[0]?.rect).toEqual({
      x: -BOX_HANDLE_PX / 2,
      y: -BOX_HANDLE_PX / 2,
      width: BOX_HANDLE_PX,
      height: BOX_HANDLE_PX,
    })
    // El último es el borde izquierdo, en el centro vertical del rectángulo.
    expect(fills[7]?.rect).toEqual({
      x: -BOX_HANDLE_PX / 2,
      y: 25 - BOX_HANDLE_PX / 2,
      width: BOX_HANDLE_PX,
      height: BOX_HANDLE_PX,
    })
  })
})

describe('BoxDrawingPrimitive — tiradores', () => {
  it('rectOf devuelve el rectángulo px de una caja conocida', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([BOX])

    expect(primitive.rectOf('box1')).toEqual({ x: 0, y: 210, width: 120, height: 30 })
    expect(primitive.rectOf('otra')).toBeNull()
  })

  it('rectOf sin chart adjunto no hay rectángulo', () => {
    const primitive = new BoxDrawingPrimitive()

    expect(primitive.rectOf('box1')).toBeNull()
  })

  it('solo la caja seleccionada pinta sus tiradores', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([BOX])
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)
    expect(context.fillRect).toHaveBeenCalledTimes(1) // la caja

    primitive.setSelected('box1')
    primitive.paneViews()[0]?.renderer()?.draw(target)
    // Acumulado: 1 de la primera pasada + (caja + 8 tiradores) de esta.
    expect(context.fillRect).toHaveBeenCalledTimes(10)
  })
})

describe('layoutPosition', () => {
  const position = createPositionBox({
    kind: 'long',
    time: time(0),
    entry: 100,
    visibleLow: 90,
    visibleHigh: 110,
    lastTime: time(4),
    style: DEFAULT_BOX_STYLE,
  })

  it('long: zona de beneficio arriba (verde) y de pérdida abajo (roja)', () => {
    const fills = layoutPosition(position, coords).filter((shape) => shape.kind === 'fill')

    // entry 100 → y200; target 110 → y190; stop 90 → y210.
    expect(fills[0]).toMatchObject({
      rect: { y: 190, height: 10 },
      color: withAlpha(CHART_COLORS.up, 0.15),
    })
    expect(fills[1]).toMatchObject({
      rect: { y: 200, height: 10 },
      color: withAlpha(CHART_COLORS.down, 0.15),
    })
  })

  it('short: la zona de beneficio queda por debajo de la entrada', () => {
    const short = createPositionBox({
      kind: 'short',
      time: time(0),
      entry: 100,
      visibleLow: 90,
      visibleHigh: 110,
      lastTime: time(4),
      style: DEFAULT_BOX_STYLE,
    })
    const fills = layoutPosition(short, coords).filter((shape) => shape.kind === 'fill')

    // target 90 → y210 (beneficio abajo); stop 110 → y190 (pérdida arriba).
    expect(fills[0]).toMatchObject({
      rect: { y: 200, height: 10 },
      color: withAlpha(CHART_COLORS.up, 0.15),
    })
    expect(fills[1]).toMatchObject({
      rect: { y: 190, height: 10 },
      color: withAlpha(CHART_COLORS.down, 0.15),
    })
  })

  it('pinta los tres niveles como líneas y el contorno de la caja', () => {
    const shapes = layoutPosition(position, coords)
    const lines = shapes.filter((shape) => shape.kind === 'line')

    expect(lines.map((line) => line.y)).toEqual([200, 210, 190]) // entry, stop, target
    expect(shapes.some((shape) => shape.kind === 'stroke')).toBe(true)
  })

  it('sin coordenadas no hay nada que pintar', () => {
    expect(layoutPosition(position, { ...coords, priceToY: () => null })).toEqual([])
  })
})

describe('tiradores de posición', () => {
  const position = createPositionBox({
    kind: 'long',
    time: time(0),
    entry: 100,
    visibleLow: 90,
    visibleHigh: 110,
    lastTime: time(4),
    style: DEFAULT_BOX_STYLE,
  })

  it('una posición seleccionada solo tiene tiradores laterales + de nivel', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([BOX, position])
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)
    // Caja normal (1) + las dos zonas de la posición (2).
    expect(context.fillRect).toHaveBeenCalledTimes(3)

    context.fillRect.mockClear()
    primitive.setSelected(position.id)
    primitive.paneViews()[0]?.renderer()?.draw(target)

    // Caja + zonas + 2 tiradores laterales + 3 de nivel (el marco es de trazo).
    expect(context.fillRect).toHaveBeenCalledTimes(8)
  })

  it('levelsOf y levelAt leen los niveles de una posición', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([position])

    expect(primitive.levelsOf(position.id)).toEqual({ entry: 100, stop: 90, target: 110 })
    expect(primitive.levelsOf('box1')).toBeNull()
    // stop 90 → y210, dentro de la tolerancia y de la caja.
    expect(primitive.levelAt(position.id, 60, 210)).toBe('stop')
    expect(primitive.levelAt(position.id, 400, 210)).toBeNull()
    expect(primitive.levelAt('box1', 60, 210)).toBeNull()
  })

  it('una caja normal no tiene niveles', () => {
    const primitive = new BoxDrawingPrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setBoxes([BOX])

    expect(primitive.levelsOf(BOX.id)).toBeNull()
    expect(primitive.levelAt(BOX.id, 10, 210)).toBeNull()
  })
})
