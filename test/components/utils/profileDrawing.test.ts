import { describe, expect, it, vi } from 'vitest'
import {
  nextDrawing,
  nextProfileId,
  profileEdgeAt,
  resizeProfile,
  snapToCandle,
} from '@/components/utils/profileDrawing'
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

describe('resizeProfile', () => {
  const profile = { id: 'p1', from: time(0), to: time(3), toExclusive: time(4) }
  /** Ancho del ancla de los fixtures (1 min, `STEP_MS`). */
  const ANCHOR = 60_000

  it('cada extremo solo mueve su lado', () => {
    expect(resizeProfile(profile, 'to', time(5), ANCHOR)).toEqual({
      id: 'p1',
      from: time(0),
      to: time(5),
      toExclusive: time(6),
    })
    expect(resizeProfile(profile, 'from', time(-2), ANCHOR)).toEqual({
      id: 'p1',
      from: time(-2),
      to: time(3),
      toExclusive: time(4),
    })
  })

  it('mover el extremo final re-ancla toExclusive al ancho del ancla dado', () => {
    // El usuario redimensiona en otro timeframe: el periodo nuevo se mide con él.
    const resized = resizeProfile(profile, 'to', time(5), 3_600_000)

    expect(resized.toExclusive).toBe(time(5) + 3_600_000)
  })

  it('mover el extremo inicial conserva toExclusive (el periodo no cambia a la derecha)', () => {
    const resized = resizeProfile(profile, 'from', time(2), 3_600_000)

    expect(resized.toExclusive).toBe(time(4))
  })

  it('no cruza el extremo opuesto: se queda pegado', () => {
    expect(resizeProfile(profile, 'from', time(9), ANCHOR)).toEqual({
      id: 'p1',
      from: time(3),
      to: time(3),
      toExclusive: time(4),
    })
    expect(resizeProfile(profile, 'to', time(-9), ANCHOR)).toEqual({
      id: 'p1',
      from: time(0),
      to: time(0),
      toExclusive: time(1),
    })
  })

  it('conserva el id', () => {
    expect(resizeProfile(profile, 'to', time(5), ANCHOR).id).toBe('p1')
  })
})

describe('profileEdgeAt', () => {
  const rect = { x: 100, y: 50, width: 200, height: 80 }

  it('detecta los dos extremos dentro de la altura de la caja', () => {
    expect(profileEdgeAt(rect, 100, 90)).toBe('from')
    expect(profileEdgeAt(rect, 300, 90)).toBe('to')
  })

  it('fuera del extremo o de la altura no hay tirador', () => {
    expect(profileEdgeAt(rect, 150, 90)).toBeNull()
    expect(profileEdgeAt(rect, 100, 200)).toBeNull()
  })
})
