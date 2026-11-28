import { describe, expect, it, vi } from 'vitest'
import {
  BOX_HIT_TOLERANCE_PX,
  boxAt,
  boxGeometry,
  boxRect,
  DEFAULT_BOX_STYLE,
  nextBoxDrawing,
  nextBoxId,
  type BoxCoordinates,
} from '@/components/utils/boxDrawing'
import { profileTime as time } from '../../support/candles'

const corner = (t: number, price: number) => ({ time: time(t), price })

/** Conversión lineal: 1 px por vela y `300 − precio` (panel de 300 px). */
const coords: BoxCoordinates = {
  timeToX: (ms) => (ms - time(0)) / 60_000,
  priceToY: (price) => 300 - price,
}

describe('boxGeometry', () => {
  it('normaliza las esquinas en cualquier orden', () => {
    expect(boxGeometry(corner(5, 40), corner(1, 80))).toEqual({
      from: time(1),
      to: time(5),
      top: 80,
      bottom: 40,
    })
    expect(boxGeometry(corner(1, 80), corner(5, 40))).toEqual({
      from: time(1),
      to: time(5),
      top: 80,
      bottom: 40,
    })
  })
})

describe('nextBoxDrawing', () => {
  it('el primer clic ancla la esquina', () => {
    expect(nextBoxDrawing({ phase: 'idle' }, { kind: 'click', point: corner(2, 100) })).toEqual({
      state: { phase: 'anchored', corner: corner(2, 100) },
    })
  })

  it('el segundo clic cierra la caja normalizada', () => {
    const first = nextBoxDrawing({ phase: 'idle' }, { kind: 'click', point: corner(4, 60) })
    const outcome = nextBoxDrawing(first.state, { kind: 'click', point: corner(1, 90) })

    expect(outcome.state).toEqual({ phase: 'idle' })
    expect(outcome.committed).toEqual({
      from: time(1),
      to: time(4),
      top: 90,
      bottom: 60,
    })
  })

  it('un segundo clic en la misma esquina cierra una caja degenerada', () => {
    const first = nextBoxDrawing({ phase: 'idle' }, { kind: 'click', point: corner(3, 50) })
    const outcome = nextBoxDrawing(first.state, { kind: 'click', point: corner(3, 50) })

    expect(outcome.committed).toEqual({
      from: time(3),
      to: time(3),
      top: 50,
      bottom: 50,
    })
  })

  it('cancelar vuelve a idle sin cerrar nada', () => {
    const anchored = nextBoxDrawing({ phase: 'idle' }, { kind: 'click', point: corner(3, 50) })
    const outcome = nextBoxDrawing(anchored.state, { kind: 'cancel' })

    expect(outcome).toEqual({ state: { phase: 'idle' } })
    expect(outcome.committed).toBeUndefined()
  })
})

describe('boxRect', () => {
  it('convierte la geometría a px normalizados', () => {
    expect(boxRect(boxGeometry(corner(2, 60), corner(0, 90)), coords)).toEqual({
      x: 0,
      y: 210,
      width: 2,
      height: 30,
    })
  })

  it('calla si el chart no conoce el tiempo o el precio', () => {
    expect(
      boxRect(boxGeometry(corner(1, 60), corner(0, 90)), { ...coords, timeToX: () => null }),
    ).toBeNull()
    expect(
      boxRect(boxGeometry(corner(1, 60), corner(0, 90)), { ...coords, priceToY: () => null }),
    ).toBeNull()
  })
})

describe('boxAt', () => {
  const targets = [
    { id: 'box1', rect: { x: 0, y: 0, width: 100, height: 100 } },
    { id: 'box2', rect: { x: 50, y: 50, width: 100, height: 100 } },
  ]

  it('selecciona la caja que contiene el punto', () => {
    expect(boxAt(targets, 10, 10)).toBe('box1')
    expect(boxAt(targets, 60, 60)).toBe('box2')
    expect(boxAt(targets, 400, 400)).toBeNull()
  })

  it('con solape gana la última pintada (la de encima)', () => {
    expect(boxAt(targets, 60, 60)).toBe('box2')
    expect(boxAt([...targets].reverse(), 60, 60)).toBe('box1')
  })

  it('admite pulsar en el borde con tolerancia, pero no lejos', () => {
    expect(boxAt(targets, -BOX_HIT_TOLERANCE_PX, 10)).toBe('box1')
    expect(boxAt(targets, -BOX_HIT_TOLERANCE_PX - 1, 10)).toBeNull()
    expect(boxAt(targets, 101, 101)).toBe('box2')
    expect(boxAt(targets, 107, 157)).toBeNull()
  })

  it('sin cajas no hay selección', () => {
    expect(boxAt([], 10, 10)).toBeNull()
  })
})

describe('nextBoxId', () => {
  it('devuelve ids distintos', () => {
    expect(nextBoxId()).not.toBe(nextBoxId())
  })
})

describe('syncBoxSequence', () => {
  /** Módulo recién importado: el contador es estado de módulo. */
  async function freshBoxDrawing() {
    vi.resetModules()
    return import('@/components/utils/boxDrawing')
  }

  it('el siguiente id queda por encima de los ids restaurados', async () => {
    const module = await freshBoxDrawing()

    module.syncBoxSequence(['box1', 'box7'])

    expect(module.nextBoxId()).toBe('box8')
  })

  it('nunca baja el contador: un id restaurado menor no reutiliza uno ya dado', async () => {
    const module = await freshBoxDrawing()
    module.syncBoxSequence(['box7'])
    expect(module.nextBoxId()).toBe('box8')

    module.syncBoxSequence(['box2'])

    expect(module.nextBoxId()).toBe('box9')
  })

  it('los ids que no siguen el patrón se ignoran', async () => {
    const module = await freshBoxDrawing()

    module.syncBoxSequence(['boxx', 'other9', 'box'])

    expect(module.nextBoxId()).toBe('box1')
  })

  it('sin ids no cambia nada', async () => {
    const module = await freshBoxDrawing()

    module.syncBoxSequence([])

    expect(module.nextBoxId()).toBe('box1')
  })
})

describe('DEFAULT_BOX_STYLE', () => {
  it('tiene color y opacidad para interior y contorno', () => {
    expect(DEFAULT_BOX_STYLE.fill).toMatch(/^#[0-9a-f]{6}$/i)
    expect(DEFAULT_BOX_STYLE.stroke).toMatch(/^#[0-9a-f]{6}$/i)
    expect(DEFAULT_BOX_STYLE.fillOpacity).toBeGreaterThanOrEqual(0)
    expect(DEFAULT_BOX_STYLE.fillOpacity).toBeLessThan(1)
    expect(DEFAULT_BOX_STYLE.strokeOpacity).toBe(1)
  })
})
