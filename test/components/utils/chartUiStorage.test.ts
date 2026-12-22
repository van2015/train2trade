import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHART_UI_KEY,
  loadPairChartUi,
  loadSessionChartUi,
  pairChartKey,
  savePairChartUi,
  saveSessionChartUi,
  type PairChartUi,
  type SessionChartUi,
} from '@/components/utils/chartUiStorage'
import { DEFAULT_INDICATOR_SETTINGS } from '@/components/utils/indicatorLines'
import { DEFAULT_VOLUME_PROFILE_SETTINGS } from '@/components/utils/volumeProfileData'
import { DEFAULT_BOX_STYLE, type BoxKind, type ChartBox } from '@/components/utils/boxDrawing'
import { Instrument } from '@/domain/instruments/instrument'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const BYBIT = 'bybit'

/** Sesión de ejemplo: solo campos globales (D2). */
const SESSION: SessionChartUi = {
  v: 1,
  instrument: 'BTC/USDT',
  timeframe: '1h',
  view: 'backtest',
  profiles: [
    { id: 'vp1', from: 1_700_000_000_000, to: 1_700_003_600_000, toExclusive: 1_700_007_200_000 },
  ],
  profileSettings: { ...DEFAULT_VOLUME_PROFILE_SETTINGS, rows: 48, mode: 'delta' },
  boxStyle: { ...DEFAULT_BOX_STYLE, fill: '#00ff00', fillOpacity: 0.4 },
}

/** Contenido de ejemplo: indicadores, cajas y rangos del par (D1/D2). */
const PAIR: PairChartUi = {
  v: 1,
  indicators: {
    sma: { enabled: true, period: 30 },
    ema: { enabled: false, period: 20 },
    rsi: { enabled: true, period: 7 },
    lowestLow: { enabled: false, period: 20 },
  },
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
  ranges: { chart: { from: 1_700_000_000_000, to: 1_700_003_600_000 }, testforward: {} },
}

/** Posición de ejemplo: geometría + los tres niveles (plan de posiciones). */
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

let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
})

describe('pairChartKey (D1)', () => {
  it('construye la clave del par y proveedor', () => {
    expect(pairChartKey(BTC, 'binance')).toBe('ui:pair-state:BTC/USDT:binance')
    expect(pairChartKey(BTC, BYBIT)).toBe('ui:pair-state:BTC/USDT:bybit')
  })

  it('proveedores distintos dan claves distintas', () => {
    expect(pairChartKey(BTC, 'binance')).not.toBe(pairChartKey(BTC, BYBIT))
  })
})

describe('chartUiStorage — sesión', () => {
  it('roundtrip: lo que se guarda se carga exactamente igual', () => {
    saveSessionChartUi(storage, SESSION)

    expect(loadSessionChartUi(storage)).toEqual(SESSION)
  })

  it('un blob v1 completo se reinterpreta como sesión: su contenido se ignora (D3)', () => {
    // El blob anterior al plan mezclaba sesión y contenido en una sola clave.
    storage.setItem(
      CHART_UI_KEY,
      JSON.stringify({
        ...SESSION,
        indicators: PAIR.indicators,
        boxes: PAIR.boxes,
        ranges: PAIR.ranges,
        rangePair: 'BTC/USDT:1h',
      }),
    )

    const loaded = loadSessionChartUi(storage)

    expect(loaded).toEqual(SESSION)
    expect(loaded).not.toHaveProperty('indicators')
    expect(loaded).not.toHaveProperty('boxes')
    expect(loaded).not.toHaveProperty('ranges')
  })

  it('sin storage no hay nada guardado y guardar es no-op', () => {
    expect(loadSessionChartUi(null)).toBeNull()
    expect(() => saveSessionChartUi(null, SESSION)).not.toThrow()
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

    expect(loadSessionChartUi(broken)).toBeNull()
    expect(() => saveSessionChartUi(broken, SESSION)).not.toThrow()
  })

  it('un JSON roto o versión desconocida descarta el blob', () => {
    storage.setItem(CHART_UI_KEY, '{no es json')
    expect(loadSessionChartUi(storage)).toBeNull()

    storage.setItem(CHART_UI_KEY, JSON.stringify({ ...SESSION, v: 2 }))
    expect(loadSessionChartUi(storage)).toBeNull()

    storage.setItem(CHART_UI_KEY, JSON.stringify({ profiles: SESSION.profiles }))
    expect(loadSessionChartUi(storage)).toBeNull()
  })

  it('un campo inválido se sustituye por su default y el resto se conserva', () => {
    storage.setItem(
      CHART_UI_KEY,
      JSON.stringify({
        ...SESSION,
        instrument: 42,
        timeframe: '9d',
        view: 'invented',
        profileSettings: { rows: -3 },
        boxStyle: 7,
      }),
    )

    expect(loadSessionChartUi(storage)).toEqual({
      ...SESSION,
      instrument: 'BTC/USDT',
      timeframe: '1h',
      view: 'chart',
      profileSettings: DEFAULT_VOLUME_PROFILE_SETTINGS,
      boxStyle: DEFAULT_BOX_STYLE,
    })
  })

  it('las entradas de profiles inválidas se descartan una a una, sin tirar el resto', () => {
    storage.setItem(
      CHART_UI_KEY,
      JSON.stringify({
        ...SESSION,
        profiles: [{ id: 'vp2', from: 1, to: 2 }, { id: 3 }],
      }),
    )

    expect(loadSessionChartUi(storage)?.profiles).toEqual([
      // Un blob anterior al plan no traía `toExclusive`: se ancla al TF de la sesión.
      { id: 'vp2', from: 1, to: 2, toExclusive: 2 + 3_600_000 },
    ])
  })

  it('un toExclusive no finito en un profile se sustituye por el mismo ancla', () => {
    storage.setItem(
      CHART_UI_KEY,
      JSON.stringify({ ...SESSION, profiles: [{ id: 'vp2', from: 1, to: 2, toExclusive: 'x' }] }),
    )

    expect(loadSessionChartUi(storage)?.profiles).toEqual([
      { id: 'vp2', from: 1, to: 2, toExclusive: 2 + 3_600_000 },
    ])
  })
})

describe('chartUiStorage — contenido del par', () => {
  const KEY = pairChartKey(BTC, 'binance')

  it('roundtrip: lo que se guarda se carga exactamente igual', () => {
    savePairChartUi(storage, KEY, PAIR)

    expect(loadPairChartUi(storage, BTC, 'binance')).toEqual(PAIR)
  })

  it('roundtrip con una posición: conserva kind y niveles', () => {
    savePairChartUi(storage, KEY, { ...PAIR, boxes: [POSITION] })

    expect(loadPairChartUi(storage, BTC, 'binance')?.boxes).toEqual([POSITION])
  })

  it('cada par y proveedor tiene su propia entrada', () => {
    savePairChartUi(storage, KEY, PAIR)
    savePairChartUi(storage, pairChartKey(BTC, BYBIT), { ...PAIR, boxes: [POSITION] })

    expect(loadPairChartUi(storage, BTC, 'binance')?.boxes).toEqual(PAIR.boxes)
    expect(loadPairChartUi(storage, BTC, BYBIT)?.boxes).toEqual([POSITION])
    expect(loadPairChartUi(storage, Instrument.of('ETH', 'USDT'), 'binance')).toBeNull()
  })

  it('una caja v1 sin kind se carga como caja normal', () => {
    savePairChartUi(storage, KEY, PAIR)
    // Se simula el blob anterior al plan de posiciones: cajas sin `kind`.
    const raw = JSON.parse(storage.getItem(KEY) ?? '{}') as Record<string, unknown>
    const boxes = raw.boxes as { kind?: string }[]
    delete boxes[0]?.kind
    storage.setItem(KEY, JSON.stringify(raw))

    const loaded = loadPairChartUi(storage, BTC, 'binance')

    expect(loaded?.boxes[0]).toMatchObject({ id: 'box1', kind: 'box' })
    expect(loaded?.boxes[0]).not.toHaveProperty('entry')
  })

  it('un kind desconocido se trata como caja normal', () => {
    savePairChartUi(storage, KEY, { ...PAIR, boxes: [{ ...POSITION, kind: 'future' as BoxKind }] })

    expect(loadPairChartUi(storage, BTC, 'binance')?.boxes[0]).toMatchObject({
      id: 'box9',
      kind: 'box',
    })
  })

  it('una posición con niveles rotos se descarta sin tirar el resto del contenido', () => {
    savePairChartUi(storage, KEY, { ...PAIR, boxes: [POSITION, ...PAIR.boxes] })
    const raw = JSON.parse(storage.getItem(KEY) ?? '{}') as Record<string, unknown>
    const boxes = raw.boxes as unknown[]
    // Nivel no numérico + posición incompleta (solo entry): se caen las dos.
    boxes.push({ ...POSITION, id: 'boxX', entry: 'no-numérico' })
    boxes.push({ ...POSITION, id: 'boxY', stop: undefined })
    storage.setItem(KEY, JSON.stringify(raw))

    const loaded = loadPairChartUi(storage, BTC, 'binance')

    expect(loaded?.boxes.map((box) => box.id)).toEqual(['box9', 'box1'])
    expect(loaded?.indicators).toEqual(PAIR.indicators)
  })

  it('un campo inválido se sustituye por su default y el resto se conserva', () => {
    storage.setItem(KEY, JSON.stringify({ ...PAIR, indicators: 'nope', ranges: 'nope' }))

    expect(loadPairChartUi(storage, BTC, 'binance')).toEqual({
      ...PAIR,
      indicators: DEFAULT_INDICATOR_SETTINGS,
      ranges: {},
    })
  })

  it('las entradas de rangos inválidas se descartan una a una, sin tirar el resto', () => {
    storage.setItem(
      KEY,
      JSON.stringify({
        ...PAIR,
        boxes: [PAIR.boxes[0], { id: 'box2', from: 'x' }],
        ranges: { chart: { from: 'x', to: 2 }, replay: { from: 5, to: 9 } },
      }),
    )

    const loaded = loadPairChartUi(storage, BTC, 'binance')
    expect(loaded?.boxes).toEqual(PAIR.boxes)
    expect(loaded?.ranges).toEqual({ replay: { from: 5, to: 9 } })
  })

  it('sin entrada o con storage ilegible ⇒ null (defaults)', () => {
    expect(loadPairChartUi(null, BTC, 'binance')).toBeNull()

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
    expect(loadPairChartUi(broken, BTC, 'binance')).toBeNull()
    expect(() => savePairChartUi(broken, KEY, PAIR)).not.toThrow()

    storage.setItem(KEY, '{no es json')
    expect(loadPairChartUi(storage, BTC, 'binance')).toBeNull()

    storage.setItem(KEY, JSON.stringify({ ...PAIR, v: 2 }))
    expect(loadPairChartUi(storage, BTC, 'binance')).toBeNull()
  })
})
