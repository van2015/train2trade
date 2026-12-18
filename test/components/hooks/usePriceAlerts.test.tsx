import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PriceAlert } from '@/domain/alerts/priceAlert'
import { Instrument } from '@/domain/instruments/instrument'
import { usePriceAlerts } from '@/components/hooks/usePriceAlerts'
import {
  alertStateKey,
  buildAlertState,
  loadAlertState,
  saveAlertState,
} from '@/components/utils/alertState'
import { candle } from '../../support/candles'
import { MemoryStorage } from '../../support/memoryStorage'

const BTC = Instrument.of('BTC', 'USDT')
const ETH = Instrument.of('ETH', 'USDT')
const T0 = 1_700_000_000_000
const HOUR = 3_600_000

/** Serie creciente: `…closes` como cierres consecutivos desde T0. */
function series(closes: number[]): readonly ReturnType<typeof candle>[] {
  return closes.map((close, index) => candle(T0 + index * HOUR, close))
}

function setup(storage: MemoryStorage | null = new MemoryStorage()) {
  const onTriggered = vi.fn()
  const utils = renderHook(
    ({
      candles,
      instrument,
    }: {
      candles: readonly ReturnType<typeof candle>[]
      instrument: Instrument
    }) => usePriceAlerts({ storage, instrument, providerId: 'binance', candles, onTriggered }),
    { initialProps: { candles: series([100]), instrument: BTC } },
  )
  return { ...utils, onTriggered, storage }
}

describe('usePriceAlerts', () => {
  it('la primera pasada solo fija el precio base: no dispara (D4)', () => {
    const storage = new MemoryStorage()
    // Alerta preexistente EXACTAMENTE en el precio actual: si la primera
    // pasada evaluara (prev = next = 100), `crossesAlert` dispararía.
    saveAlertState(
      storage,
      alertStateKey(BTC, 'binance'),
      buildAlertState([PriceAlert.of(100, 'alert1', T0)]),
    )
    const { result, onTriggered } = setup(storage)

    expect(result.current.alerts).toHaveLength(1)
    expect(result.current.alerts[0]?.status).toBe('active')
    expect(onTriggered).not.toHaveBeenCalled()
  })

  it('un precio nuevo que cruza dispara, persiste y notifica (b)', () => {
    const storage = new MemoryStorage()
    saveAlertState(
      storage,
      alertStateKey(BTC, 'binance'),
      buildAlertState([PriceAlert.of(110, 'alert1', T0)]),
    )
    const { result, rerender, onTriggered } = setup(storage)
    expect(result.current.alerts).toHaveLength(1)

    // Precio nuevo que cruza 110 (prev 100 → next 120).
    rerender({ candles: series([100, 120]), instrument: BTC })

    expect(onTriggered).toHaveBeenCalledTimes(1)
    expect(result.current.alerts[0]?.status).toBe('triggered')
    expect(result.current.alerts[0]?.triggeredAt).not.toBeNull()
    // Persistida en la clave del par (D3).
    expect(loadAlertState(storage, BTC, 'binance')?.alerts[0]?.status).toBe('triggered')
  })

  it('una disparada no vuelve a disparar en pasadas siguientes (c)', () => {
    const storage = new MemoryStorage()
    saveAlertState(
      storage,
      alertStateKey(BTC, 'binance'),
      buildAlertState([PriceAlert.of(110, 'alert1', T0)]),
    )
    const { rerender, onTriggered } = setup(storage)

    rerender({ candles: series([100, 120]), instrument: BTC })
    expect(onTriggered).toHaveBeenCalledTimes(1)

    // Más precios que seguirían "cruzando": ya está disparada.
    rerender({ candles: series([100, 120, 130, 90]), instrument: BTC })

    expect(onTriggered).toHaveBeenCalledTimes(1)
    expect(loadAlertState(storage, BTC, 'binance')?.alerts[0]?.status).toBe('triggered')
  })

  it('addAlert persiste en la clave del par y removeAlert la borra (d)', () => {
    const storage = new MemoryStorage()
    const { result } = setup(storage)

    act(() => result.current.addAlert(110))

    expect(result.current.alerts).toHaveLength(1)
    expect(result.current.alerts[0]?.price).toBe(110)
    expect(loadAlertState(storage, BTC, 'binance')?.alerts).toHaveLength(1)

    act(() => result.current.removeAlert(result.current.alerts[0]!.id))

    expect(result.current.alerts).toHaveLength(0)
    expect(loadAlertState(storage, BTC, 'binance')?.alerts).toHaveLength(0)
  })

  it('cambiar de par lee las del destino y re-baselinea (e/D4)', () => {
    const storage = new MemoryStorage()
    saveAlertState(
      storage,
      alertStateKey(BTC, 'binance'),
      buildAlertState([PriceAlert.of(110, 'alert1', T0)]),
    )
    saveAlertState(
      storage,
      alertStateKey(ETH, 'binance'),
      buildAlertState([PriceAlert.of(50, 'alert2', T0)]),
    )
    const { result, rerender, onTriggered } = setup(storage)
    expect(result.current.alerts.map((alert) => alert.price)).toEqual([110])

    // Cambio de par: con el baseline viejo (100) el precio 40 "cruzaría" 50 —
    // si no se re-baselineara, dispararía en la primera pasada.
    rerender({ candles: series([40]), instrument: ETH })

    expect(result.current.alerts.map((alert) => alert.price)).toEqual([50])
    expect(onTriggered).not.toHaveBeenCalled()

    // Y con el baseline del par nuevo (40) el siguiente cruce sí evalúa.
    rerender({ candles: series([40, 60]), instrument: ETH })
    expect(onTriggered).toHaveBeenCalledTimes(1)
  })

  it('sin storage todo vive en memoria y no lanza (f)', () => {
    const { result } = setup(null)

    act(() => result.current.addAlert(110))
    expect(result.current.alerts).toHaveLength(1)

    const id = result.current.alerts[0]?.id
    act(() => result.current.removeAlert(id!))
    expect(result.current.alerts).toHaveLength(0)
  })

  it('rearmAlert vuelve a active y dispara de nuevo con el siguiente cruce (g)', () => {
    const storage = new MemoryStorage()
    saveAlertState(
      storage,
      alertStateKey(BTC, 'binance'),
      buildAlertState([PriceAlert.of(110, 'alert1', T0)]),
    )
    const { result, rerender, onTriggered } = setup(storage)

    rerender({ candles: series([100, 120]), instrument: BTC })
    expect(onTriggered).toHaveBeenCalledTimes(1)

    act(() => result.current.rearmAlert(result.current.alerts[0]!.id))
    expect(result.current.alerts[0]?.status).toBe('active')
    expect(loadAlertState(storage, BTC, 'binance')?.alerts[0]?.status).toBe('active')

    // El precio vuelve a cruzar en sentido contrario (120 → 100).
    rerender({ candles: series([100, 120, 100]), instrument: BTC })
    expect(onTriggered).toHaveBeenCalledTimes(2)
  })

  // Plan `alerts-background-plan.md`, D2: la vía del stream comparte la
  // lógica con el effect de la serie.
  describe('onPrice (vía del stream, D2)', () => {
    function setupFiredAlert() {
      const storage = new MemoryStorage()
      saveAlertState(
        storage,
        alertStateKey(BTC, 'binance'),
        buildAlertState([PriceAlert.of(110, 'alert1', T0)]),
      )
      return setup(storage)
    }

    it('evalúa un tick del stream: dispara y persiste como el effect', () => {
      const { storage, result, onTriggered } = setupFiredAlert()
      // El effect fijó el baseline (100) en el montaje sin disparar.
      expect(result.current.alerts[0]?.status).toBe('active')

      act(() => result.current.onPrice(120))

      expect(onTriggered).toHaveBeenCalledTimes(1)
      expect(result.current.alerts[0]?.status).toBe('triggered')
      expect(loadAlertState(storage, BTC, 'binance')?.alerts[0]?.status).toBe('triggered')
    })

    it('sin doble disparo entre el stream y el effect (comparten prevPriceRef)', () => {
      const { result, rerender, onTriggered } = setupFiredAlert()

      act(() => result.current.onPrice(120))
      expect(onTriggered).toHaveBeenCalledTimes(1)

      // El effect corre después con la serie (cierre 100): prev=120 → next=100
      // "cruzaría" 110, pero ya está `triggered` — el filtro la excluye.
      rerender({ candles: series([100]), instrument: BTC })

      expect(onTriggered).toHaveBeenCalledTimes(1)

      // Y con el mismo precio del tick no evalúa (prev === next).
      act(() => result.current.onPrice(120))
      expect(onTriggered).toHaveBeenCalledTimes(1)
    })

    it('una disparada no re-dispara por ninguna de las dos vías (c)', () => {
      const { result, rerender, onTriggered } = setupFiredAlert()

      act(() => result.current.onPrice(120))
      rerender({ candles: series([100, 120, 90]), instrument: BTC })
      act(() => result.current.onPrice(80))

      expect(onTriggered).toHaveBeenCalledTimes(1)
      expect(result.current.alerts[0]?.status).toBe('triggered')
    })
  })
})
