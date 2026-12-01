import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHART_UI_KEY,
  loadChartUi,
  saveChartUi,
  type StoredChartUi,
} from '@/components/utils/chartUiStorage'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { DEFAULT_BOX_STYLE, type BoxKind, type ChartBox } from '@/components/utils/boxDrawing'
import { MemoryStorage } from '../../support/memoryStorage'

const STATE: StoredChartUi = {
  v: 1,
  instrument: 'BTC/USDT',
  timeframe: '1h',
  view: 'backtest',
  indicators: {
    sma: { enabled: true, period: 30 },
    ema: { enabled: false, period: 20 },
    rsi: { enabled: true, period: 7 },
    lowestLow: { enabled: false, period: 20 },
  },
  profiles: [{ id: 'vp1', from: 1_700_000_000_000, to: 1_700_003_600_000 }],
  profileSettings: { ...DEFAULT_VOLUME_PROFILE_SETTINGS, rows: 48, mode: 'delta' },
  boxes: [
    {
      id: 'box1',
      kind: 'box',
      from: 1_700_000_000_000,
      to: 1_700_003_600_000,
      top: 120,
      bottom: 90,
      style: { ...DEFAULT_BOX_STYLE, fill: '#ff0000', fillOpacity: 0.4 },
    },
  ],
  boxStyle: DEFAULT_BOX_STYLE,
  ranges: { chart: { from: 1_700_000_000_000, to: 1_700_003_600_000 }, testforward: {} },
  rangePair: 'BTC/USDT:1h',
}

let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
})

describe('chartUiStorage', () => {
  it('roundtrip: lo que se guarda se carga exactamente igual', () => {
    saveChartUi(storage, STATE)

    expect(loadChartUi(storage)).toEqual(STATE)
  })

  /** Posición de ejemplo: geometría + los tres niveles (D2). */
  const POSITION: ChartBox = {
    id: 'box9',
    kind: 'long',
    from: 1_700_000_000_000,
    to: 1_700_003_600_000,
    top: 110,
    bottom: 90,
    entry: 100,
    stop: 90,
    target: 110,
    style: DEFAULT_BOX_STYLE,
  }

  it('roundtrip con una posición: conserva kind y niveles', () => {
    saveChartUi(storage, { ...STATE, boxes: [POSITION] })

    expect(loadChartUi(storage)?.boxes).toEqual([POSITION])
  })

  it('una caja v1 sin kind se carga como caja normal', () => {
    saveChartUi(storage, STATE)
    // Se simula el blob anterior al plan de posiciones: cajas sin `kind`.
    const raw = JSON.parse(storage.getItem(CHART_UI_KEY) ?? '{}') as Record<string, unknown>
    const boxes = raw.boxes as { kind?: string }[]
    delete boxes[0]?.kind
    storage.setItem(CHART_UI_KEY, JSON.stringify(raw))

    const loaded = loadChartUi(storage)

    expect(loaded?.boxes[0]).toMatchObject({ id: 'box1', kind: 'box' })
    expect(loaded?.boxes[0]).not.toHaveProperty('entry')
  })

  it('un kind desconocido se trata como caja normal', () => {
    saveChartUi(storage, { ...STATE, boxes: [{ ...POSITION, kind: 'future' as BoxKind }] })

    expect(loadChartUi(storage)?.boxes[0]).toMatchObject({ id: 'box9', kind: 'box' })
  })

  it('una posición con niveles rotos se descarta sin tirar el resto del blob', () => {
    saveChartUi(storage, { ...STATE, boxes: [POSITION, ...STATE.boxes] })
    const raw = JSON.parse(storage.getItem(CHART_UI_KEY) ?? '{}') as Record<string, unknown>
    const boxes = raw.boxes as unknown[]
    // Nivel no numérico + posición incompleta (solo entry): se caen las dos.
    boxes.push({ ...POSITION, id: 'boxX', entry: 'no-numérico' })
    boxes.push({ ...POSITION, id: 'boxY', stop: undefined })
    storage.setItem(CHART_UI_KEY, JSON.stringify(raw))

    const loaded = loadChartUi(storage)

    expect(loaded?.boxes.map((box) => box.id)).toEqual(['box9', 'box1'])
    expect(loaded?.indicators).toEqual(STATE.indicators)
    expect(loaded?.profiles).toEqual(STATE.profiles)
  })

  it('sin storage no hay nada guardado y guardar es no-op', () => {
    expect(loadChartUi(null)).toBeNull()
    expect(() => saveChartUi(null, STATE)).not.toThrow()
  })

  it('un storage que lanza no rompe la UI', () => {
    const broken = {
      getItem() {
        throw new Error('denegado')
      },
      setItem() {
        throw new Error('cuota')
      },
      removeItem() {
        throw new Error('denegado')
      },
    } as unknown as Storage

    expect(loadChartUi(broken)).toBeNull()
    expect(() => saveChartUi(broken, STATE)).not.toThrow()
  })

  it('un JSON roto descarta el blob', () => {
    storage.setItem(CHART_UI_KEY, '{no es json')

    expect(loadChartUi(storage)).toBeNull()
  })

  it('una versión de esquema desconocida descarta el blob entero', () => {
    storage.setItem(CHART_UI_KEY, JSON.stringify({ ...STATE, v: 2 }))
    expect(loadChartUi(storage)).toBeNull()

    storage.setItem(CHART_UI_KEY, JSON.stringify({ indicators: STATE.indicators }))
    expect(loadChartUi(storage)).toBeNull()
  })

  it('un campo inválido se sustituye por su default y el resto se conserva', () => {
    saveChartUi(storage, STATE)
    const raw = JSON.parse(storage.getItem(CHART_UI_KEY) ?? '{}') as Record<string, unknown>
    storage.setItem(
      CHART_UI_KEY,
      JSON.stringify({
        ...raw,
        instrument: 42,
        timeframe: '9d',
        view: 'invented',
        indicators: 'nope',
        profileSettings: { rows: -3 },
        boxStyle: 7,
        ranges: 'nope',
        rangePair: 42,
      }),
    )

    expect(loadChartUi(storage)).toEqual({
      ...STATE,
      instrument: 'BTC/USDT',
      timeframe: '1h',
      view: 'chart',
      indicators: DEFAULT_INDICATOR_SETTINGS,
      profileSettings: DEFAULT_VOLUME_PROFILE_SETTINGS,
      boxStyle: DEFAULT_BOX_STYLE,
      ranges: {},
      rangePair: '',
    })
  })

  it('las entradas de una lista inválidas se descartan una a una, sin tirar el resto', () => {
    saveChartUi(storage, STATE)
    const raw = JSON.parse(storage.getItem(CHART_UI_KEY) ?? '{}') as Record<string, unknown>
    storage.setItem(
      CHART_UI_KEY,
      JSON.stringify({
        ...raw,
        boxes: [STATE.boxes[0], { id: 'box2', from: 'x' }],
        profiles: [{ id: 'vp2', from: 1, to: 2 }, { id: 3 }],
        ranges: { chart: { from: 'x', to: 2 }, replay: { from: 5, to: 9 } },
      }),
    )

    const loaded = loadChartUi(storage)
    expect(loaded?.boxes).toEqual(STATE.boxes)
    expect(loaded?.profiles).toEqual([{ id: 'vp2', from: 1, to: 2 }])
    expect(loaded?.ranges).toEqual({ replay: { from: 5, to: 9 } })
  })
})
