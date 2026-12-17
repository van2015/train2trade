import { afterEach, describe, expect, it, vi } from 'vitest'
import { PriceAlert } from '@/domain/alerts/priceAlert'
import { Instrument } from '@/domain/instruments/instrument'
import { notifyPriceAlert, requestAlertPermission } from '@/components/utils/priceNotification'

const BTC = Instrument.of('BTC', 'USDT')
const ALERT = PriceAlert.of(45_000, 'alert1', 1_700_000_000_000)

/** Stub de `Notification` que registra permiso, peticiones y mensajes. */
function stubNotification(permission: 'default' | 'granted' | 'denied') {
  const sent: { title: string; options: NotificationOptions | undefined }[] = []
  const requestPermission = vi.fn(async () => permission)
  class FakeNotification {
    constructor(title: string, options?: NotificationOptions) {
      sent.push({ title, options })
    }
    static permission = permission
    static requestPermission = requestPermission
  }
  vi.stubGlobal('Notification', FakeNotification)
  return { sent, requestPermission }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('requestAlertPermission (D9)', () => {
  it('pide permiso solo si está sin decidir', () => {
    const { requestPermission } = stubNotification('default')

    requestAlertPermission()

    expect(requestPermission).toHaveBeenCalledTimes(1)
  })

  it('con permiso ya concedido o denegado no vuelve a pedir', () => {
    for (const permission of ['granted', 'denied'] as const) {
      const { requestPermission } = stubNotification(permission)

      requestAlertPermission()

      expect(requestPermission).not.toHaveBeenCalled()
    }
  })

  it('sin API Notification (contexto inseguro) no lanza', () => {
    vi.stubGlobal('Notification', undefined)

    expect(() => requestAlertPermission()).not.toThrow()
    expect(() => notifyPriceAlert(ALERT, BTC)).not.toThrow()
  })

  it('un Notification que lanza al pedir no propaga', () => {
    vi.stubGlobal('Notification', {
      permission: 'default',
      requestPermission: vi.fn(() => {
        throw new Error('bloqueado')
      }),
    })

    expect(() => requestAlertPermission()).not.toThrow()
  })
})

describe('notifyPriceAlert (D5)', () => {
  it('con permiso concedido notifica con el instrumento y el precio formateado', () => {
    const { sent } = stubNotification('granted')

    notifyPriceAlert(ALERT, BTC)

    expect(sent).toHaveLength(1)
    expect(sent[0]?.title).toBe('Alerta BTC/USDT')
    expect(sent[0]?.options?.body).toContain('45')
  })

  it('sin permiso concedido no notifica', () => {
    for (const permission of ['default', 'denied'] as const) {
      const { sent } = stubNotification(permission)

      notifyPriceAlert(ALERT, BTC)

      expect(sent).toHaveLength(0)
    }
  })

  it('un Notification que lanza al construir no propaga', () => {
    // Clase cuyo constructor lanza (patrón de los tests de error del repo).
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'
        static requestPermission = vi.fn()
        constructor() {
          throw new Error('sin permiso')
        }
      },
    )

    expect(() => notifyPriceAlert(ALERT, BTC)).not.toThrow()
  })
})
