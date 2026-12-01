import { describe, expect, it, vi } from 'vitest'
import {
  boxGeometry,
  createPositionBox,
  DEFAULT_BOX_STYLE,
  nextBoxDrawing,
  nextBoxId,
  resizeBox,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import { profileTime as time } from '../../support/candles'

const corner = (t: number, price: number) => ({ time: time(t), price })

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

describe('resizeBox', () => {
  const box: ChartBox = {
    id: 'box1',
    from: time(0),
    to: time(2),
    top: 90,
    bottom: 60,
    style: DEFAULT_BOX_STYLE,
  }

  it('un borde solo mueve ese lado', () => {
    expect(resizeBox(box, 'right', { time: time(5), price: 999 })).toMatchObject({
      from: time(0),
      to: time(5),
      top: 90,
      bottom: 60,
    })
    expect(resizeBox(box, 'left', { time: time(-1), price: 999 })).toMatchObject({
      from: time(-1),
      to: time(2),
    })
    expect(resizeBox(box, 'top', { time: 0, price: 120 })).toMatchObject({ top: 120, bottom: 60 })
    expect(resizeBox(box, 'bottom', { time: 0, price: 40 })).toMatchObject({ top: 90, bottom: 40 })
  })

  it('una esquina mueve los dos ejes a la vez', () => {
    expect(resizeBox(box, 'bottom-left', { time: time(-1), price: 40 })).toMatchObject({
      from: time(-1),
      to: time(2),
      top: 90,
      bottom: 40,
    })
  })

  it('normaliza si el tirador cruza el borde opuesto', () => {
    const crossed = resizeBox(box, 'left', { time: time(5), price: 999 })

    expect(crossed.from).toBeLessThanOrEqual(crossed.to)
    expect(crossed.top).toBeGreaterThanOrEqual(crossed.bottom)
  })

  it('conserva el id y el estilo de la caja', () => {
    expect(resizeBox(box, 'right', { time: time(5), price: 999 })).toEqual({ ...box, to: time(5) })
  })
})

describe('createPositionBox', () => {
  it('envuelve la regla del dominio (stop visible + target 1:1) con id y estilo', () => {
    const box = createPositionBox({
      kind: 'long',
      time: time(1),
      entry: 100,
      visibleLow: 90,
      visibleHigh: 110,
      lastTime: time(5),
      style: DEFAULT_BOX_STYLE,
    })

    expect(box).toMatchObject({
      kind: 'long',
      from: time(1),
      to: time(5),
      entry: 100,
      stop: 90,
      target: 110,
      top: 110,
      bottom: 90,
      style: DEFAULT_BOX_STYLE,
    })
    expect(box.id).toMatch(/^box\d+$/)
  })
})
