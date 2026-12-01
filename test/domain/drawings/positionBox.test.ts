import { describe, expect, it } from 'vitest'
import {
  positionFromClick,
  positionLevels,
  positionWithLevels,
  resizePositionLevel,
  riskRewardRatio,
  type LeveledBox,
  type PositionClick,
  type PositionDraft,
  type PositionLevels,
} from '@/domain/drawings/positionBox'

/** Niveles de una posición ya validados (los tests trabajan sobre posiciones). */
function levelsOf(box: PositionDraft): PositionLevels {
  const levels = positionLevels(box)
  if (levels === null) throw new Error('se esperaba una caja de posición')
  return levels
}

const T0 = 1_700_000_000_000
const HOUR = 3_600_000

const click: Omit<PositionClick, 'kind'> = {
  time: T0 + HOUR,
  entry: 100,
  visibleLow: 90,
  visibleHigh: 110,
  lastTime: T0 + 5 * HOUR,
}

describe('positionFromClick', () => {
  it('long: el stop va al mínimo visible y el target a 1:1 por encima', () => {
    const box = positionFromClick({ kind: 'long', ...click })

    expect(box.entry).toBe(100)
    expect(box.stop).toBe(90)
    expect(box.target).toBe(110) // espejo: 100 + (100 − 90)
    expect(box.kind).toBe('long')
  })

  it('short: el stop va al máximo visible y el target a 1:1 por debajo', () => {
    const box = positionFromClick({ kind: 'short', ...click })

    expect(box.entry).toBe(100)
    expect(box.stop).toBe(110)
    expect(box.target).toBe(90) // espejo: 100 − (110 − 100)
    expect(box.kind).toBe('short')
  })

  it('si el extremo visible queda en el lado erróneo, el stop se limita al correcto (D5)', () => {
    // Entrada por debajo de todo el rango visible: el mínimo no sirve como stop.
    const box = positionFromClick({
      kind: 'long',
      ...click,
      entry: 50,
      visibleLow: 90,
      visibleHigh: 110,
    })

    const { entry, stop, target } = levelsOf(box)
    expect(stop).toBeLessThan(entry)
    expect(target).toBeGreaterThan(entry)
  })

  it('con rango visible plano el stop no queda pegado a la entrada', () => {
    const box = positionFromClick({
      kind: 'long',
      ...click,
      entry: 100,
      visibleLow: 100,
      visibleHigh: 100,
    })

    const { entry, stop, target } = levelsOf(box)
    expect(stop).toBeLessThan(entry)
    expect(target).toBeGreaterThan(entry)
  })

  it('el rectángulo lo derivan los niveles y el tiempo va del clic a la última vela', () => {
    const box = positionFromClick({ kind: 'long', ...click })

    expect(box.from).toBe(T0 + HOUR)
    expect(box.to).toBe(T0 + 5 * HOUR)
    const { entry, stop, target } = levelsOf(box)
    expect(box.top).toBe(Math.max(entry, stop, target))
    expect(box.bottom).toBe(Math.min(entry, stop, target))
  })

  it('si el clic cae más allá de la última vela, from/to se normalizan', () => {
    const box = positionFromClick({ kind: 'long', ...click, time: T0 + 9 * HOUR })

    expect(box.from).toBe(T0 + 5 * HOUR)
    expect(box.to).toBe(T0 + 9 * HOUR)
  })
})

describe('positionWithLevels', () => {
  const box = positionFromClick({ kind: 'long', ...click })

  it('mover un nivel rederiva top/bottom y conserva el resto', () => {
    const moved = positionWithLevels(box, { entry: 105, stop: 95, target: 115 })

    expect(moved.entry).toBe(105)
    expect(moved.stop).toBe(95)
    expect(moved.target).toBe(115)
    expect(moved.top).toBe(115)
    expect(moved.bottom).toBe(95)
    expect(moved.kind).toBe('long')
    expect(moved.from).toBe(box.from)
  })

  it('resizePositionLevel solo cambia el nivel pedido', () => {
    const moved = resizePositionLevel(box, 'stop', 95)

    expect(moved.stop).toBe(95)
    expect(moved.entry).toBe(box.entry)
    expect(moved.target).toBe(box.target)
    expect(moved.top).toBe(box.target)
    expect(moved.bottom).toBe(95)
  })

  it('sobre una caja normal no hay niveles: no cambia nada', () => {
    const plain: LeveledBox = { top: 110, bottom: 90 }

    expect(positionLevels(plain)).toBeNull()
    expect(resizePositionLevel(plain, 'stop', 42)).toBe(plain)
  })
})

describe('riskRewardRatio', () => {
  const base = { kind: 'long' as const, ...click }

  it('una posición 1:1 da 1', () => {
    expect(riskRewardRatio(positionFromClick(base))).toBe(1)
  })

  it('una asimétrica da el cociente recompensa/riesgo', () => {
    const box = positionWithLevels(positionFromClick(base), { entry: 100, stop: 95, target: 120 })

    expect(riskRewardRatio(box)).toBe(4) // recompensa 20 sobre riesgo 5
  })

  it('una caja normal o un stop pegado a la entrada no tienen ratio', () => {
    const plain: LeveledBox = { top: 110, bottom: 90 }
    expect(riskRewardRatio(plain)).toBeNull()

    const degenerate = positionWithLevels(positionFromClick(base), {
      entry: 100,
      stop: 100,
      target: 110,
    })
    expect(riskRewardRatio(degenerate)).toBeNull()
  })
})
