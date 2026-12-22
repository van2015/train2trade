import { describe, expect, it } from 'vitest'
import { Timeframe } from '@/domain/candles/timeframe'
import { PROFILE_MAX_BARS, resolveProfileWindow } from '@/domain/volumeProfile/profileTimeframe'

const FROM = 1_700_000_000_000
const MINUTE = 60_000
const DAY = 86_400_000

/** Ventana de un periodo de `minutes` minutos que empieza en `FROM`. */
function windowOf(minutes: number) {
  return resolveProfileWindow(FROM, FROM + minutes * MINUTE)
}

describe('resolveProfileWindow', () => {
  describe('elección de temporalidad por longitud del rango', () => {
    it('un rango de una vela de 1h se calcula con velas de 1m', () => {
      const window = windowOf(60)

      expect(window.timeframe).toBe(Timeframe.MINUTE)
    })

    it('un rango de 4 días se calcula con velas de 5m', () => {
      // 4 días = 5760 minutos: más de 5000 velas de 1m, pero solo 1152 de 5m.
      const window = windowOf(4 * 24 * 60)

      expect(window.timeframe).toBe(Timeframe.FIVE_MINUTES)
    })

    it('un rango de 30 días se calcula con velas de 15m', () => {
      const window = windowOf(30 * 24 * 60)

      expect(window.timeframe).toBe(Timeframe.FIFTEEN_MINUTES)
    })

    it('un rango de 120 días se calcula con velas de 1h', () => {
      const window = windowOf(120 * 24 * 60)

      expect(window.timeframe).toBe(Timeframe.HOUR)
    })

    it('un rango de 800 días se calcula con velas de 4h', () => {
      const window = windowOf(800 * 24 * 60)

      expect(window.timeframe).toBe(Timeframe.FOUR_HOURS)
    })

    it('un rango de 3000 días se calcula con velas de 1d', () => {
      const window = windowOf(3000 * 24 * 60)

      expect(window.timeframe).toBe(Timeframe.DAY)
    })

    it('la frontera de 5000 velas de 1m sigue en 1m y la siguiente salta a 5m', () => {
      expect(windowOf(5000).timeframe).toBe(Timeframe.MINUTE)
      expect(windowOf(5001).timeframe).toBe(Timeframe.FIVE_MINUTES)
    })
  })

  describe('recorte cuando ni 1d cabe', () => {
    it('un rango de 6000 días recorta el inicio conservando el final', () => {
      const toExclusive = FROM + 6000 * DAY

      const window = resolveProfileWindow(FROM, toExclusive)

      expect(window.from).toBe(toExclusive - PROFILE_MAX_BARS * DAY)
      expect(window.toExclusive).toBe(toExclusive)
      expect(window.timeframe).toBe(Timeframe.DAY)
    })
  })

  describe('rangos degenerados', () => {
    it('un rango vacío devuelve 1m sin tocar los extremos', () => {
      const window = resolveProfileWindow(FROM, FROM)

      expect(window).toEqual({ from: FROM, toExclusive: FROM, timeframe: Timeframe.MINUTE })
    })

    it('un rango invertido devuelve 1m sin lanzar', () => {
      const window = resolveProfileWindow(FROM + MINUTE, FROM)

      expect(window).toEqual({
        from: FROM + MINUTE,
        toExclusive: FROM,
        timeframe: Timeframe.MINUTE,
      })
    })
  })

  it('es determinista: la misma entrada devuelve la misma ventana', () => {
    const params = [FROM, FROM + 4 * 24 * 60 * MINUTE] as const

    expect(resolveProfileWindow(...params)).toEqual(resolveProfileWindow(...params))
  })

  it('Timeframe.ALL está en orden ascendente (la secuencia depende de ese orden)', () => {
    const ascending = Timeframe.ALL.every((timeframe, index, all) => {
      const previous = all[index - 1]
      return previous === undefined || timeframe.ms > previous.ms
    })

    expect(ascending).toBe(true)
  })

  it('el tope de velas es el de TradingView (5000)', () => {
    expect(PROFILE_MAX_BARS).toBe(5000)
  })
})
