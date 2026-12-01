import { describe, expect, it } from 'vitest'
import { createPositionBox, DEFAULT_BOX_STYLE, type ChartBox } from '@/components/utils/boxDrawing'
import {
  BOX_LEVEL_HANDLE_PX,
  levelAtY,
  levelCenters,
  type BoxCoordinates,
} from '@/components/utils/boxCoordinates'
import {
  positionLevels,
  positionWithLevels,
  type PositionLevels,
} from '@/domain/drawings/positionBox'

/** Niveles de una posición ya validados (los tests trabajan sobre posiciones). */
function levelsOf(box: ChartBox): PositionLevels {
  const levels = positionLevels(box)
  if (levels === null) throw new Error('se esperaba una caja de posición')
  return levels
}

/** Conversión lineal: 10 px por unidad de precio, panel de 300 px. */
const coords: BoxCoordinates = {
  timeToX: (ms) => ms / 1_000,
  priceToY: (price) => 300 - price,
}

const T0 = 1_700_000_000_000
const HOUR = 3_600_000

describe('tiradores de nivel', () => {
  const box = createPositionBox({
    kind: 'long',
    time: T0 + HOUR,
    entry: 100,
    visibleLow: 90,
    visibleHigh: 110,
    lastTime: T0 + 5 * HOUR,
    style: DEFAULT_BOX_STYLE,
  })

  it('levelCenters devuelve los tres niveles con su y en px', () => {
    const centers = levelCenters(box, coords)

    expect(centers.map((center) => center.level)).toEqual(['entry', 'stop', 'target'])
    expect(centers.find((center) => center.level === 'stop')?.y).toBe(300 - levelsOf(box).stop)
  })

  it('levelAtY devuelve el nivel más cercano dentro de la tolerancia', () => {
    const stopY = 300 - levelsOf(box).stop

    expect(levelAtY(box, coords, stopY)).toBe('stop')
    expect(levelAtY(box, coords, stopY + BOX_LEVEL_HANDLE_PX / 2)).toBe('stop')
    expect(levelAtY(box, coords, stopY + BOX_LEVEL_HANDLE_PX)).toBeNull()
  })

  it('con dos niveles pegados gana el más cercano', () => {
    const tight = positionWithLevels(box, { entry: 100, stop: 99.5, target: 100.5 })

    expect(levelAtY(tight, coords, 300 - 99.6)).toBe('stop')
    expect(levelAtY(tight, coords, 300 - 100.4)).toBe('target')
  })

  it('una caja normal no tiene tiradores de nivel', () => {
    const plain: ChartBox = {
      id: 'box1',
      from: T0,
      to: T0 + HOUR,
      top: 110,
      bottom: 90,
      style: DEFAULT_BOX_STYLE,
    }

    expect(levelCenters(plain, coords)).toEqual([])
    expect(levelAtY(plain, coords, 250)).toBeNull()
  })
})
