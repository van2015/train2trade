import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { IPrimitivePaneRenderer } from 'lightweight-charts'
import { CHART_COLORS } from '@/components/utils/chartColors'
import {
  buildProfileRender,
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  VolumeProfileSettings,
} from '@/components/utils/volumeProfileData'
import {
  layoutDraft,
  layoutProfile,
  layoutProfileHandles,
  profileRect,
  ProfileCoordinates,
  ProfileLineShape,
  ProfileRect,
  ProfileShape,
  VolumeProfilePrimitive,
} from '@/components/utils/volumeProfilePrimitive'
import { chartMock, seriesMock, type SeriesMock } from '../../support/lightweightChartsMock'
import { profileCandle, profileTime as time } from '../../support/candles'

type DrawTarget = Parameters<IPrimitivePaneRenderer['draw']>[0]
type AttachedParams = Parameters<VolumeProfilePrimitive['attached']>[0]

/** Coordenadas lineales: 60 px por vela y 300 − precio (panel de 300 px). */
const coords: ProfileCoordinates = {
  timeToX: (ms) => ((ms - 1_000_000) / 60_000) * 60,
  priceToY: (price) => 300 - price,
  width: 500,
  height: 300,
}

function settings(patch: Partial<VolumeProfileSettings> = {}): VolumeProfileSettings {
  return { ...DEFAULT_VOLUME_PROFILE_SETTINGS, ...patch }
}

function rects(shapes: readonly ProfileShape[]): ProfileRect[] {
  return shapes.filter((shape): shape is ProfileRect => shape.kind === 'rect')
}

function lines(shapes: readonly ProfileShape[]): ProfileLineShape[] {
  return shapes.filter((shape): shape is ProfileLineShape => shape.kind === 'line')
}

/** Tres velas de rango disjunto sobre [0, 90] en 3 filas: volúmenes [10, 70, 20]. */
const CANDLES = [
  profileCandle(0, 0, 30, 10),
  profileCandle(1, 30, 60, 70),
  profileCandle(2, 60, 90, 20, false),
]
const SPEC = { id: 'p1', from: time(0), to: time(2), toExclusive: time(3) }

/** Serie simulada del primitive (una instancia nueva por test). */
let series: SeriesMock

function attach(primitive: VolumeProfilePrimitive) {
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
    (seconds) => ((seconds * 1000 - 1_000_000) / 60_000) * 60,
  )
  series.priceToCoordinate.mockImplementation((price) => 300 - price)
}

beforeEach(() => {
  vi.clearAllMocks()
  chartMock.timeScaleMock.timeToCoordinate.mockReturnValue(null)
  series = seriesMock.make()
  series.priceToCoordinate.mockReturnValue(null)
})

describe('layoutProfile', () => {
  const render = buildProfileRender(CANDLES, SPEC, settings({ rows: 3 }))

  it('pinta caja, barras y líneas en ese orden (POC encima)', () => {
    const shapes = layoutProfile(render!, coords)

    expect(shapes.map((shape) => shape.kind)).toEqual([
      'rect',
      'rect',
      'rect',
      'rect',
      'line',
      'line',
      'line',
    ])
    expect(shapes[0]).toEqual({
      kind: 'rect',
      x: 0,
      y: 210,
      width: 120,
      height: 90,
      color: CHART_COLORS.vpBox,
    })
  })

  it('las barras miden weight × widthPct% del ancho de la caja, ancladas a la izquierda', () => {
    const bars = rects(layoutProfile(render!, coords)).slice(1)

    // Filas [0,30), [30,60), [60,90) → y 270/300, 240/270 y 210/240; ancho = weight × 48.
    expect(bars[0]).toMatchObject({ x: 0, y: 270, height: 30, color: CHART_COLORS.vpTotal })
    expect(bars[0]?.width).toBeCloseTo((10 / 70) * 48, 10)
    expect(bars[1]).toEqual({
      kind: 'rect',
      x: 0,
      y: 240,
      width: 48,
      height: 30,
      color: CHART_COLORS.vpTotal,
    })
    expect(bars[2]?.width).toBeCloseTo((20 / 70) * 48, 10)
  })

  it('con placement right las barras se anclan al borde derecho de la caja', () => {
    const shapes = layoutProfile(
      buildProfileRender(CANDLES, SPEC, settings({ rows: 3, placement: 'right' }))!,
      coords,
    )
    const widest = rects(shapes)[2]

    expect(widest).toMatchObject({ x: 72, width: 48 })
  })

  it('las líneas usan color y grosor por tipo (POC sólida de 2 px, VA discontinuas)', () => {
    expect(lines(layoutProfile(render!, coords))).toEqual([
      {
        kind: 'line',
        x0: 0,
        x1: 120,
        y: 240,
        color: CHART_COLORS.vpVah,
        lineWidth: 1,
        dashed: true,
      },
      {
        kind: 'line',
        x0: 0,
        x1: 120,
        y: 270,
        color: CHART_COLORS.vpVal,
        lineWidth: 1,
        dashed: true,
      },
      {
        kind: 'line',
        x0: 0,
        x1: 120,
        y: 255,
        color: CHART_COLORS.vpPoc,
        lineWidth: 2,
        dashed: false,
      },
    ])
  })

  it('showBox false omite la caja', () => {
    const shapes = layoutProfile(
      buildProfileRender(CANDLES, SPEC, settings({ rows: 3, showBox: false }))!,
      coords,
    )

    expect(rects(shapes).some((rect) => rect.color === CHART_COLORS.vpBox)).toBe(false)
  })

  it('si el chart no conoce algún tiempo o precio no dibuja (en vez de lanzar)', () => {
    expect(layoutProfile(render!, { ...coords, timeToX: () => null })).toEqual([])
    expect(layoutProfile(render!, { ...coords, priceToY: () => null })).toEqual([])
  })

  it('omite solo las barras cuyo precio no tiene coordenada', () => {
    const shapes = layoutProfile(render!, {
      ...coords,
      priceToY: (price) => (price === 30 ? null : 300 - price),
    })

    // Se pierden las filas 0 (priceTo 30) y 1 (priceFrom 30) y la línea VAL.
    expect(rects(shapes)).toHaveLength(2)
    expect(lines(shapes).map((line) => line.y)).toEqual([240, 255])
  })

  describe('colores por modo', () => {
    /** Vela alcista 10 + bajista 30 sobre todo el rango: delta −20 en cada fila. */
    const mixed = [profileCandle(0, 0, 100, 10), profileCandle(1, 0, 100, 30, false)]
    const mixedSpec = { ...SPEC, to: time(1) }

    it('updown segmenta la barra en up (verde) y down (rojo)', () => {
      const shapes = layoutProfile(
        buildProfileRender(mixed, mixedSpec, settings({ rows: 2, mode: 'updown' }))!,
        coords,
      )
      const bars = rects(shapes).slice(1)

      // Caja de 60 px (time(0)…time(1)) → barra de 60 × 40% = 24 px: up 25% = 6, down 18.
      expect(bars).toHaveLength(4)
      expect(bars[0]).toMatchObject({ color: CHART_COLORS.vpUp, width: 6 })
      expect(bars[1]).toMatchObject({ color: CHART_COLORS.vpDown, width: 18 })
      expect(bars[2]).toMatchObject({ color: CHART_COLORS.vpUp, width: 6 })
      expect(bars[3]).toMatchObject({ color: CHART_COLORS.vpDown, width: 18 })
    })

    it('delta colorea por signo (share > 0.5 up, < 0.5 down, = 0.5 total)', () => {
      const delta = (candles: typeof mixed) =>
        layoutProfile(
          buildProfileRender(candles, mixedSpec, settings({ rows: 1, mode: 'delta' }))!,
          coords,
        )

      const bearish = delta(mixed)
      const bullish = delta([profileCandle(0, 0, 100, 30), profileCandle(1, 0, 100, 10, false)])
      const flat = delta([profileCandle(0, 0, 100, 10), profileCandle(1, 0, 100, 10, false)])

      // Caja de 60 px → la fila (peso 1) mide 60 × 40% = 24 px.
      expect(rects(bearish)[1]).toMatchObject({ color: CHART_COLORS.vpDown, width: 24 })
      expect(rects(bullish)[1]).toMatchObject({ color: CHART_COLORS.vpUp, width: 24 })
      expect(rects(flat)[1]).toMatchObject({ color: CHART_COLORS.vpTotal, width: 0 })
    })
  })
})

describe('layoutDraft', () => {
  it('dibuja la caja a altura completa entre los dos tiempos', () => {
    expect(layoutDraft({ from: time(0), to: time(1) }, coords)).toEqual([
      { kind: 'rect', x: 0, y: 0, width: 60, height: 300, color: CHART_COLORS.vpDraft },
    ])
  })

  it('normaliza el rango invertido y calla si el chart no conoce el tiempo', () => {
    expect(layoutDraft({ from: time(1), to: time(0) }, coords)[0]).toMatchObject({
      x: 0,
      width: 60,
    })
    expect(layoutDraft({ from: time(0), to: time(1) }, { ...coords, timeToX: () => null })).toEqual(
      [],
    )
  })
})

describe('VolumeProfilePrimitive', () => {
  it('sin contenido no hay renderer', () => {
    const primitive = new VolumeProfilePrimitive()

    expect(primitive.paneViews()[0]?.renderer()).toBeNull()
  })

  it('la vista es estable y setRenders/setDraft piden redibujo', () => {
    const primitive = new VolumeProfilePrimitive()
    const requestUpdate = attach(primitive)

    expect(primitive.paneViews()[0]).toBe(primitive.paneViews()[0])
    expect(primitive.paneViews()[0]?.renderer()).toBeNull()

    primitive.setRenders([buildProfileRender(CANDLES, SPEC, settings({ rows: 3 }))!])
    expect(requestUpdate).toHaveBeenCalledTimes(1)
    expect(primitive.paneViews()[0]?.renderer()).not.toBeNull()

    primitive.setDraft({ from: time(0), to: time(1) })
    expect(requestUpdate).toHaveBeenCalledTimes(2)

    primitive.setRenders([])
    primitive.setDraft(null)
    expect(primitive.paneViews()[0]?.renderer()).toBeNull()
  })

  it('al desadjuntar deja de pintar (sin chart/series no hay coordenadas)', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setRenders([buildProfileRender(CANDLES, SPEC, settings({ rows: 3 }))!])
    primitive.detached()
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).not.toHaveBeenCalled()
  })

  it('pinta caja, barras y líneas con las coordenadas del chart', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setRenders([buildProfileRender(CANDLES, SPEC, settings({ rows: 3 }))!])
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)

    // Los tiempos se convierten a segundos antes de consultarse al chart.
    expect(chartMock.timeScaleMock.timeToCoordinate).toHaveBeenCalledWith(1000)
    expect(context.fillRect).toHaveBeenCalledTimes(4)
    expect(context.fillRect).toHaveBeenNthCalledWith(1, 0, 210, 120, 90)
    expect(context.stroke).toHaveBeenCalledTimes(3)
    expect(context.setLineDash).toHaveBeenCalledWith([4, 4])
    expect(context.setLineDash).toHaveBeenCalledWith([])
  })

  it('mezcla el perfil y la caja de dibujo en el mismo pintado', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setRenders([buildProfileRender(CANDLES, SPEC, settings({ rows: 3 }))!])
    primitive.setDraft({ from: time(1), to: time(2) })
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).toHaveBeenCalledTimes(5)
    expect(context.fillRect).toHaveBeenLastCalledWith(60, 0, 60, 300)
  })
})

describe('escala con hueco', () => {
  it('con la escala, un perfil que termina fuera de datos se pinta', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    primitive.setScale({
      timeToX: (ms) => (ms > time(2) ? 300 : coords.timeToX(ms)),
      xToTime: () => null,
      priceToY: (price) => 300 - price,
      yToPrice: () => null,
      timeAtIndex: () => null, // solo lo usa el viewport del chart
    })
    const render = buildProfileRender(
      CANDLES,
      { id: 'p1', from: time(0), to: time(5), toExclusive: time(6) },
      settings({
        rows: 3,
      }),
    )
    primitive.setRenders([render!])

    const { context, target } = fakeTarget()
    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).toHaveBeenCalled()
  })
})

describe('selección y tiradores del perfil', () => {
  const render = buildProfileRender(CANDLES, SPEC, settings({ rows: 3 }))!

  it('profileRect devuelve la caja px del rango dibujado', () => {
    expect(profileRect(render, coords)).toEqual({ x: 0, y: 210, width: 120, height: 90 })
    expect(profileRect(render, { ...coords, timeToX: () => null })).toBeNull()
  })

  it('rectOf devuelve el rectángulo de un perfil conocido', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setRenders([render])

    expect(primitive.rectOf('p1')).toEqual({ x: 0, y: 210, width: 120, height: 90 })
    expect(primitive.rectOf('otro')).toBeNull()
  })

  it('hitTest devuelve el perfil bajo el puntero (lo último pintado gana)', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setRenders([render])

    expect(primitive.hitTest(60, 250)).toMatchObject({ externalId: 'p1', zOrder: 'normal' })
    expect(primitive.hitTest(400, 400)).toBeNull()
  })

  it('los tiradores se pintan solo con el perfil seleccionado', () => {
    const primitive = new VolumeProfilePrimitive()
    attach(primitive)
    attachCoordinates()
    primitive.setRenders([render])
    const { context, target } = fakeTarget()

    primitive.paneViews()[0]?.renderer()?.draw(target)
    expect(context.fillRect).not.toHaveBeenCalledWith(-4, 210, 8, 90)

    primitive.setSelected('p1')
    primitive.paneViews()[0]?.renderer()?.draw(target)

    expect(context.fillRect).toHaveBeenCalledWith(-4, 210, 8, 90)
    expect(context.fillRect).toHaveBeenCalledWith(116, 210, 8, 90)
    expect(layoutProfileHandles(render, coords)).toHaveLength(2)
  })
})
