import { describe, expect, it } from 'vitest'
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
})

describe('nextProfileId', () => {
  it('devuelve ids distintos', () => {
    expect(nextProfileId()).not.toBe(nextProfileId())
  })
})
