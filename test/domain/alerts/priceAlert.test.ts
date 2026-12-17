import { describe, expect, it } from 'vitest'
import {
  InvalidPriceAlertError,
  PriceAlert,
  crossesAlert,
  nextAlertId,
  syncAlertSequence,
} from '@/domain/alerts/priceAlert'

const NOW = 1_700_000_000_000

describe('PriceAlert', () => {
  it('crea una alerta activa con id y reloj aportados por el llamador', () => {
    const alert = PriceAlert.of(45_000, 'alert1', NOW)

    expect(alert.id).toBe('alert1')
    expect(alert.price).toBe(45_000)
    expect(alert.status).toBe('active')
    expect(alert.createdAt).toBe(NOW)
    expect(alert.triggeredAt).toBeNull()
  })

  it('un precio no finito o ≤ 0 lanza InvalidPriceAlertError', () => {
    expect(() => PriceAlert.of(0, 'alert1', NOW)).toThrow(InvalidPriceAlertError)
    expect(() => PriceAlert.of(-5, 'alert1', NOW)).toThrow(InvalidPriceAlertError)
    expect(() => PriceAlert.of(Number.NaN, 'alert1', NOW)).toThrow(InvalidPriceAlertError)
    expect(() => PriceAlert.of('100', 'alert1', NOW)).toThrow(InvalidPriceAlertError)
  })

  it('el nombre del error permite identificarlo en la UI', () => {
    try {
      PriceAlert.of(0, 'alert1', NOW)
      expect.unreachable('debió lanzar')
    } catch (error) {
      expect((error as InvalidPriceAlertError).name).toBe('InvalidPriceAlertError')
    }
  })

  it('triggered y rearmed devuelven copias (inmutabilidad)', () => {
    const active = PriceAlert.of(110, 'alert1', NOW)

    const fired = active.triggered(NOW + 1000)
    expect(active.status).toBe('active') // la original no cambia
    expect(fired.status).toBe('triggered')
    expect(fired.triggeredAt).toBe(NOW + 1000)

    const rearmed = fired.rearmed()
    expect(fired.status).toBe('triggered') // la disparada no cambia
    expect(rearmed.status).toBe('active')
    expect(rearmed.triggeredAt).toBeNull()
    expect(rearmed.price).toBe(fired.price)
    expect(rearmed.createdAt).toBe(fired.createdAt)
  })

  it('toJSON produce la forma serializable', () => {
    const fired = PriceAlert.of(110, 'alert1', NOW).triggered(NOW + 1)

    expect(fired.toJSON()).toEqual({
      id: 'alert1',
      price: 110,
      status: 'triggered',
      createdAt: NOW,
      triggeredAt: NOW + 1,
    })
  })

  describe('from (tolerancia)', () => {
    it('revive una forma válida', () => {
      const revived = PriceAlert.from({
        id: 'alert2',
        price: 99.5,
        status: 'triggered',
        createdAt: NOW,
        triggeredAt: NOW + 5,
      })

      expect(revived?.id).toBe('alert2')
      expect(revived?.status).toBe('triggered')
      expect(revived?.price).toBe(99.5)
    })

    it('forma ajena ⇒ null (una alerta mala no rompe la lista)', () => {
      expect(PriceAlert.from(null)).toBeNull()
      expect(PriceAlert.from('alerta')).toBeNull()
      expect(
        PriceAlert.from({ id: '', price: 1, status: 'active', createdAt: 1, triggeredAt: null }),
      ).toBeNull()
      expect(
        PriceAlert.from({ id: 'a', price: 0, status: 'active', createdAt: 1, triggeredAt: null }),
      ).toBeNull()
      expect(
        PriceAlert.from({ id: 'a', price: 1, status: 'exploded', createdAt: 1, triggeredAt: null }),
      ).toBeNull()
      expect(
        PriceAlert.from({
          id: 'a',
          price: 1,
          status: 'active',
          createdAt: 'ayer',
          triggeredAt: null,
        }),
      ).toBeNull()
      expect(
        PriceAlert.from({
          id: 'a',
          price: 1,
          status: 'triggered',
          createdAt: 1,
          triggeredAt: null,
        }),
      ).toBeNull()
    })
  })
})

describe('crossesAlert (D2)', () => {
  it('cruce normal en cualquier dirección', () => {
    expect(crossesAlert(100, 120, 110)).toBe(true) // sube hasta110
    expect(crossesAlert(120, 100, 110)).toBe(true) // baja hasta110
  })

  it('un salto por encima/abajo también cuenta', () => {
    expect(crossesAlert(100, 150, 110)).toBe(true)
    expect(crossesAlert(120, 80, 110)).toBe(true)
  })

  it('toque exacto del objetivo', () => {
    expect(crossesAlert(100, 110, 110)).toBe(true)
    expect(crossesAlert(110, 110, 110)).toBe(true)
  })

  it('mismo lado del objetivo no cruza', () => {
    expect(crossesAlert(100, 105, 110)).toBe(false)
    expect(crossesAlert(120, 125, 110)).toBe(false)
    expect(crossesAlert(100, 100, 110)).toBe(false)
  })
})

describe('secuencia de ids (patrón syncBoxSequence)', () => {
  it('sync se re-adelanta a las ids restauradas y las nuevas no colisionan', () => {
    syncAlertSequence([{ id: 'alert7' }, { id: 'alert3' }, { id: 'otra' }])

    expect(nextAlertId()).toBe('alert8')
    expect(nextAlertId()).toBe('alert9')
  })
})
