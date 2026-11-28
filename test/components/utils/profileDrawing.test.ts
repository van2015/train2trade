import { describe, expect, it, vi } from 'vitest'
import { nextDrawing, nextProfileId, snapToCandle } from '@/components/utils/profileDrawing'
import { profileCandle, profileTime as time } from '../../support/candles'

describe('nextDrawing', () => {
  it('el primer clic ancla el rango', () => {
    expect(nextDrawing({ phase: 'idle' }, { kind: 'click', time: time(5) })).toEqual({
      state: { phase: 'anchored', from: time(5) },
    })
  })

  it('el segundo clic cierra el rango con from <= to', () => {
    const first = nextDrawing({ phase: 'idle' }, { kind: 'click', time: time(10) })
    const outcome = nextDrawing(first.state, { kind: 'click', time: time(4) })

    expect(outcome.state).toEqual({ phase: 'idle' })
    expect(outcome.committed).toEqual({ from: time(4), to: time(10) })
  })

  it('un doble clic en la misma vela cierra un rango de una vela', () => {
    const first = nextDrawing({ phase: 'idle' }, { kind: 'click', time: time(7) })
    const outcome = nextDrawing(first.state, { kind: 'click', time: time(7) })

    expect(outcome.committed).toEqual({ from: time(7), to: time(7) })
  })

  it('cancelar vuelve a idle sin cerrar nada', () => {
    const anchored = nextDrawing({ phase: 'idle' }, { kind: 'click', time: time(3) })
    const outcome = nextDrawing(anchored.state, { kind: 'cancel' })

    expect(outcome).toEqual({ state: { phase: 'idle' } })
    expect(outcome.committed).toBeUndefined()
  })
})

describe('snapToCandle', () => {
  const candles = [
    profileCandle(0, 0, 10, 1),
    profileCandle(1, 0, 10, 1),
    profileCandle(2, 0, 10, 1),
  ]

  it('devuelve el tiempo de la vela más cercana', () => {
    expect(snapToCandle(candles, time(1) + 5_000)).toBe(time(1))
    expect(snapToCandle(candles, time(1) - 40_000)).toBe(time(0))
  })

  it('con empate de distancia gana la primera (determinista)', () => {
    expect(snapToCandle(candles, time(0) + 30_000)).toBe(time(0))
  })

  it('sin velas devuelve null', () => {
    expect(snapToCandle([], time(0))).toBeNull()
  })

  it('en el hueco el tiempo queda libre (sin imán a los extremos)', () => {
    // D2: fuera de los datos no hay vela a la que anclar.
    expect(snapToCandle(candles, time(2) + 10_000)).toBe(time(2) + 10_000)
    expect(snapToCandle(candles, time(0) - 10_000)).toBe(time(0) - 10_000)
  })
})

describe('nextProfileId', () => {
  it('devuelve ids distintos', () => {
    expect(nextProfileId()).not.toBe(nextProfileId())
  })
})

describe('syncProfileSequence', () => {
  /** Módulo recién importado: el contador es estado de módulo. */
  async function freshProfileDrawing() {
    vi.resetModules()
    return import('@/components/utils/profileDrawing')
  }

  it('el siguiente id queda por encima de los ids restaurados', async () => {
    const module = await freshProfileDrawing()

    module.syncProfileSequence(['vp1', 'vp7'])

    expect(module.nextProfileId()).toBe('vp8')
  })

  it('los ids que no siguen el patrón se ignoran', async () => {
    const module = await freshProfileDrawing()

    module.syncProfileSequence(['vpx', 'other9', 'vp'])

    expect(module.nextProfileId()).toBe('vp1')
  })

  it('sin ids no cambia nada', async () => {
    const module = await freshProfileDrawing()

    module.syncProfileSequence([])

    expect(module.nextProfileId()).toBe('vp1')
  })
})
