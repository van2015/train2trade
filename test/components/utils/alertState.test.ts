import { beforeEach, describe, expect, it } from 'vitest'
import { PriceAlert } from '@/domain/alerts/priceAlert'
import { Instrument } from '@/domain/instruments/instrument'
import {
  alertStateKey,
  buildAlertState,
  loadAlertState,
  saveAlertState,
} from '@/components/utils/alertState'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const ETH = Instrument.of('ETH', 'USDT')
const NOW = 1_700_000_000_000

const ACTIVE = PriceAlert.of(110, 'alert1', NOW)
const FIRED = PriceAlert.of(200, 'alert2', NOW).triggered(NOW + 5)

let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
})

describe('alertState', () => {
  it('la clave es por par y proveedor (D3)', () => {
    expect(alertStateKey(BTC, 'binance')).toBe('ui:alert-state:BTC/USDT:binance')
    expect(alertStateKey(BTC, 'bybit')).toBe('ui:alert-state:BTC/USDT:bybit')
    expect(alertStateKey(ETH, 'binance')).toBe('ui:alert-state:ETH/USDT:binance')
  })

  it('roundtrip: lo que se guarda se carga exactamente igual', () => {
    saveAlertState(storage, alertStateKey(BTC, 'binance'), buildAlertState([ACTIVE, FIRED]))

    const loaded = loadAlertState(storage, BTC, 'binance')

    expect(loaded?.v).toBe(1)
    expect(loaded?.alerts.map((alert) => alert.toJSON())).toEqual([ACTIVE.toJSON(), FIRED.toJSON()])
    // Revividas como instancias, no como JSON crudo.
    expect(loaded?.alerts[0]).toBeInstanceOf(PriceAlert)
  })

  it('cada par y proveedor tiene su propia entrada', () => {
    saveAlertState(storage, alertStateKey(BTC, 'binance'), buildAlertState([ACTIVE]))
    saveAlertState(storage, alertStateKey(BTC, 'bybit'), buildAlertState([FIRED]))

    expect(loadAlertState(storage, BTC, 'binance')?.alerts).toHaveLength(1)
    expect(loadAlertState(storage, BTC, 'binance')?.alerts[0]?.price).toBe(110)
    expect(loadAlertState(storage, BTC, 'bybit')?.alerts[0]?.price).toBe(200)
    expect(loadAlertState(storage, ETH, 'binance')).toBeNull()
  })

  it('una alerta inválida en la lista se descarta sin tirar el resto', () => {
    storage.setItem(
      alertStateKey(BTC, 'binance'),
      JSON.stringify({
        v: 1,
        alerts: [ACTIVE.toJSON(), { id: 'mala', price: -1 }, FIRED.toJSON()],
      }),
    )

    const loaded = loadAlertState(storage, BTC, 'binance')

    expect(loaded?.alerts.map((alert) => alert.id)).toEqual(['alert1', 'alert2'])
  })

  it('JSON roto, versión desconocida o forma ajena ⇒ null', () => {
    const key = alertStateKey(BTC, 'binance')

    storage.setItem(key, '{no es json')
    expect(loadAlertState(storage, BTC, 'binance')).toBeNull()

    storage.setItem(key, JSON.stringify({ v: 2, alerts: [] }))
    expect(loadAlertState(storage, BTC, 'binance')).toBeNull()

    storage.setItem(key, JSON.stringify({ alerts: [] }))
    expect(loadAlertState(storage, BTC, 'binance')).toBeNull()

    storage.setItem(key, JSON.stringify({ v: 1, alerts: 'no-array' }))
    expect(loadAlertState(storage, BTC, 'binance')).toBeNull()
  })

  it('sin storage: cargar da null y guardar es no-op', () => {
    expect(loadAlertState(null, BTC, 'binance')).toBeNull()
    expect(() =>
      saveAlertState(null, alertStateKey(BTC, 'binance'), buildAlertState([ACTIVE])),
    ).not.toThrow()
  })

  it('un storage que lanza no rompe la UI', () => {
    const broken = {
      getItem() {
        throw new Error('denegado')
      },
      setItem() {
        throw new Error('cuota')
      },
      removeItem() {
        throw new Error('denegado')
      },
    } as unknown as Storage

    expect(loadAlertState(broken, BTC, 'binance')).toBeNull()
    expect(() =>
      saveAlertState(broken, alertStateKey(BTC, 'binance'), buildAlertState([ACTIVE])),
    ).not.toThrow()
  })
})
