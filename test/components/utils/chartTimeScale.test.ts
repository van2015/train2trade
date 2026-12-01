import { describe, expect, it } from 'vitest'
import { createGapScale, type ScaleChannels } from '@/components/utils/chartTimeScale'
import type { Candle } from '@/domain/candles/candle'
import { candle } from '../../support/candles'

const T0 = 1_700_000_000_000
const HOUR = 3_600_000

/** Serie horaria regular con cierres crecientes: rango de precios 89–111. */
const SERIES = [90, 95, 100, 105, 110].map((close, index) => candle(T0 + index * HOUR, close))

/**
 * Canales con el comportamiento de lightweight-charts sobre una fuente viva:
 * responden solo en datos (tiempos de vela, precios dentro del rango) y se
 * leen en cada llamada, como hace el chart real.
 */
function chartLikeChannels(source: () => readonly Candle[] = () => SERIES): ScaleChannels {
  const times = () => source().map((entry) => entry.time)
  const bounds = () => {
    const candles = source()
    return {
      low: Math.min(...candles.map((entry) => entry.low)),
      high: Math.max(...candles.map((entry) => entry.high)),
    }
  }
  return {
    timeToX: (time) => {
      const index = times().indexOf(time)
      return index < 0 ? null : index * 10
    },
    xToTime: (x) => {
      const known = times()
      if (x < 0 || x > (known.length - 1) * 10 || x % 10 !== 0) return null
      return known[x / 10] ?? null
    },
    priceToY: (price) => {
      const { low, high } = bounds()
      return price >= low && price <= high ? 1000 - price * 10 : null
    },
    yToPrice: (y) => {
      const price = (1000 - y) / 10
      const { low, high } = bounds()
      return price >= low && price <= high ? price : null
    },
  }
}

function scale(candles: readonly Candle[] = SERIES, channels?: ScaleChannels) {
  return createGapScale(channels ?? chartLikeChannels(() => candles), () => candles)
}

describe('createGapScale', () => {
  it('traduce el índice lógico fuera de datos con la vela nominal (hueco)', () => {
    const gap = scale()

    expect(gap.timeAtIndex(-2)).toBe(T0 - 2 * HOUR)
    expect(gap.timeAtIndex(SERIES.length - 1 + 3)).toBe(T0 + (SERIES.length + 2) * HOUR)
  })

  it('un índice lógico fraccional dentro de los datos interpola entre sus velas', () => {
    const gap = scale()

    expect(gap.timeAtIndex(1.5)).toBe(T0 + 1.5 * HOUR)
  })

  it('sin velas no hay índice que traducir', () => {
    expect(scale([]).timeAtIndex(0)).toBeNull()
  })

  it('dentro de los datos devuelve la coordenada del canal', () => {
    const gap = scale()

    expect(gap.timeToX(T0 + 2 * HOUR)).toBe(20)
    expect(gap.xToTime(30)).toBe(T0 + 3 * HOUR)
    expect(gap.priceToY(100)).toBe(0)
    expect(gap.yToPrice(0)).toBe(100)
  })

  it('más allá de la última vela la posición sigue la escala del chart (hueco derecho)', () => {
    const gap = scale()

    // índice 4 + (8 h − 4 h)/1 h = 8 → x = 0 + 8 × 10 px por vela
    expect(gap.timeToX(T0 + 8 * HOUR)).toBe(80)
    expect(gap.xToTime(80)).toBe(T0 + 8 * HOUR)
  })

  it('antes de la primera vela extrapola hacia la izquierda', () => {
    const gap = scale()

    expect(gap.timeToX(T0 - 2 * HOUR)).toBe(-20)
    expect(gap.xToTime(-20)).toBe(T0 - 2 * HOUR)
  })

  it('el hueco hace ida y vuelta exacta', () => {
    const gap = scale()

    for (const x of [-30, -10, 25, 50, 80, 120]) {
      const time = gap.xToTime(x)
      expect(time, `x=${x}`).not.toBeNull()
      expect(gap.timeToX(time as number), `x=${x}`).toBe(x)
    }
  })

  it('los tiempos intermedios que no son vela se interpolan entre sus vecinas', () => {
    const gap = scale()

    expect(gap.timeToX(T0 + 2.5 * HOUR)).toBe(25)
    expect(gap.xToTime(25)).toBe(T0 + 2.5 * HOUR)
  })

  it('en una serie con huecos el extremo se ancla en la última vela real', () => {
    // Faltan las velas de 3 h y 4 h: no puede anclarse en tPrimera + n × delta.
    const sparse = [T0, T0 + HOUR, T0 + 2 * HOUR, T0 + 5 * HOUR].map((time, index) =>
      candle(time, 100 + index),
    )
    const gap = scale(sparse)

    expect(gap.timeToX(T0 + 6 * HOUR)).toBe(40)
    expect(gap.xToTime(40)).toBe(T0 + 6 * HOUR)
  })

  it('fuera del rango de precios de las velas extrapola con su pendiente', () => {
    const gap = scale()

    // El canal solo responde dentro de [89, 111]; la pendiente es −10 px por precio.
    expect(gap.priceToY(200)).toBe(-1000)
    expect(gap.yToPrice(-1000)).toBe(200)
  })

  it('si el canal ya resuelve el hueco, se usa él', () => {
    const extrapolating: ScaleChannels = {
      ...chartLikeChannels(),
      timeToX: (time) => (time - T0) / HOUR,
      xToTime: (x) => T0 + x * HOUR,
    }
    const gap = scale(SERIES, extrapolating)

    expect(gap.timeToX(T0 + 8 * HOUR)).toBe(8)
    expect(gap.xToTime(8)).toBe(T0 + 8 * HOUR)
  })

  it('con una sola vela el hueco no es calculable y se queda en su extremo', () => {
    const lone = [candle(T0, 100)]
    const gap = scale(lone)

    expect(gap.timeToX(T0 + 10 * HOUR)).toBe(0)
    expect(gap.xToTime(0)).toBe(T0)
  })

  it('sin velas o sin canales no hay nada que convertir', () => {
    const empty = scale([])
    expect(empty.timeToX(T0)).toBeNull()
    expect(empty.xToTime(10)).toBeNull()
    expect(empty.priceToY(100)).toBeNull()
    expect(empty.yToPrice(100)).toBeNull()

    const dead: ScaleChannels = {
      timeToX: () => null,
      xToTime: () => null,
      priceToY: () => null,
      yToPrice: () => null,
    }
    const gap = scale(SERIES, dead)
    expect(gap.timeToX(T0 + 8 * HOUR)).toBeNull()
    expect(gap.xToTime(80)).toBeNull()
    expect(gap.priceToY(200)).toBeNull()
    expect(gap.yToPrice(-1000)).toBeNull()
  })

  it('lee las velas frescas en cada llamada (la escala es estable)', () => {
    const holder: { candles: readonly Candle[] } = { candles: [] }
    const gap = createGapScale(
      chartLikeChannels(() => holder.candles),
      () => holder.candles,
    )

    expect(gap.timeToX(T0 + 8 * HOUR)).toBeNull()

    holder.candles = SERIES

    expect(gap.timeToX(T0 + 8 * HOUR)).toBe(80)
  })
})
