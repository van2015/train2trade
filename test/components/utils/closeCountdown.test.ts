import { describe, expect, it } from 'vitest'
import { Timeframe } from '@/domain/candles/timeframe'
import { formatCloseCountdown, remainingToClose } from '@/components/utils/closeCountdown'

const HOUR = Timeframe.HOUR.ms
const MINUTE = Timeframe.MINUTE.ms
const T0 = 1_700_002_800_000 // frontera de hora alineada a la rejilla (472223 × 3 600 000)

describe('remainingToClose (plan candle-close-countdown-plan.md, D2)', () => {
  it('a mitad de periodo devuelve lo que falta hasta el cierre', () => {
    expect(remainingToClose(T0 + 1_800_000, Timeframe.HOUR, 0)).toBe(1_800_000)
    expect(remainingToClose(T0 + 59 * MINUTE, Timeframe.HOUR, 0)).toBe(MINUTE)
  })

  it('en el borde de apertura devuelve el periodo completo (no0)', () => {
    expect(remainingToClose(T0, Timeframe.HOUR, 0)).toBe(HOUR)
    expect(remainingToClose(T0 + HOUR, Timeframe.HOUR, 0)).toBe(HOUR)
  })

  it('el cierre cae en la rejilla definida por el offset', () => {
    const offset = 90_000 // rejilla desplazada1,5 min (p. ej. proveedor no epoch)
    expect(remainingToClose(offset, Timeframe.HOUR, offset)).toBe(HOUR)
    expect(remainingToClose(offset + 60_000, Timeframe.HOUR, offset)).toBe(HOUR - 60_000)
    // Justo antes de la frontera de la rejilla: queda1 ms.
    expect(remainingToClose(offset - 1, Timeframe.HOUR, offset)).toBe(1)
  })

  it('un offset mayor que el periodo se normaliza', () => {
    // Igual que con el offset reducido: en la frontera, periodo completo.
    expect(remainingToClose(30_000, Timeframe.MINUTE, MINUTE + 30_000)).toBe(MINUTE)
    expect(remainingToClose(30_001, Timeframe.MINUTE, MINUTE + 30_000)).toBe(MINUTE - 1)
  })
})

describe('formatCloseCountdown (plan candle-close-countdown-plan.md, D3)', () => {
  it('menos de una hora ⇒ mm:ss', () => {
    expect(formatCloseCountdown(299_000)).toBe('04:59')
    expect(formatCloseCountdown(59_000)).toBe('00:59')
    expect(formatCloseCountdown(60_000)).toBe('01:00')
    expect(formatCloseCountdown(0)).toBe('00:00')
  })

  it('una hora o más ⇒ H:mm:ss', () => {
    expect(formatCloseCountdown(HOUR)).toBe('1:00:00')
    expect(formatCloseCountdown(3_723_000)).toBe('1:02:03')
    // Justo por debajo de la hora sigue en mm:ss (frontera de D3).
    expect(formatCloseCountdown(59 * 60_000 + 59_000)).toBe('59:59')
  })

  it('un día o más ⇒ Dd H:mm:ss', () => {
    expect(formatCloseCountdown(86_400_000)).toBe('1d 0:00:00')
    expect(formatCloseCountdown(183_600_000)).toBe('2d 3:00:00')
  })

  it('valores negativos ⇒00:00 (nunca cuenta hacia atrás)', () => {
    expect(formatCloseCountdown(-5)).toBe('00:00')
  })
})
