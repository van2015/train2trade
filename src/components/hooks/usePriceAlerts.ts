import { useEffect, useRef, useState } from 'react'
import {
  PriceAlert,
  crossesAlert,
  nextAlertId,
  syncAlertSequence,
} from '@/domain/alerts/priceAlert'
import type { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'
import type { Candle } from '@/domain/candles/candle'
import {
  alertStateKey,
  buildAlertState,
  loadAlertState,
  saveAlertState,
} from '@/components/utils/alertState'
import { requestAlertPermission } from '@/components/utils/priceNotification'

export interface UsePriceAlertsOptions {
  /** Almacén (`null`/ausente ⇒ alertas solo en memoria, sin persistir). */
  storage?: Storage | null
  instrument: Instrument
  providerId: ProviderId
  /** Serie expuesta: las 3 fuentes de precio (tick del feed, descarga, import) convergen aquí. */
  candles: readonly Candle[]
  /** Se dispara con cada alerta que cruza (→ notificación, D5). */
  onTriggered: (alert: PriceAlert) => void
}

export interface PriceAlertsSlice {
  alerts: readonly PriceAlert[]
  /** Añade una alerta activa en `price` y pide permiso de notificación (D9). */
  addAlert(price: number): void
  removeAlert(id: string): void
  /** Vuelve a `active` una disparada (D10). */
  rearmAlert(id: string): void
  /**
   * Evalúa un precio nuevo llegado **por el stream** (plan
   * `alerts-background-plan.md`, D2): misma función `evaluate` que el effect
   * de la serie — comparten `prevPriceRef`, así que no hay doble disparo.
   */
  onPrice(price: number): void
}

/**
 * Alertas de precio (plan `price-alerts-plan.md`, D3/D4/D7 + `alerts-
 * background-plan.md`, D2): estado, **clave por `par:proveedor`** y evaluación
 * con **cada precio nuevo** por dos vías — el effect sobre la serie (imports,
 * descargas, baseline) y `onPrice` (cada mensaje del stream, que no depende de
 * timers en2º plano). La primera pasada (montar o cambiar de par) solo fija el
 * precio base sin evaluar (D4). Una alerta dispara una sola vez
 * (`active → triggered`); nada lanza hacia la UI: la persistencia degrada a
 * no-op y los errores de notificación los traga `priceNotification`.
 */
export function usePriceAlerts({
  storage = null,
  instrument,
  providerId,
  candles,
  onTriggered,
}: UsePriceAlertsOptions): PriceAlertsSlice {
  const [alerts, setAlerts] = useState<readonly PriceAlert[]>([])
  /** Último precio evaluado; `null` = sin baseline aún (D4). */
  const prevPriceRef = useRef<number | null>(null)
  const onTriggeredRef = useRef(onTriggered)
  onTriggeredRef.current = onTriggered

  const persist = (next: readonly PriceAlert[]): void => {
    saveAlertState(storage, alertStateKey(instrument, providerId), buildAlertState(next))
  }

  // Carga por par (D3): al montar y al cambiar de par/proveedor — y se
  // re-baselinea, porque el precio anterior describe otro mercado (D4).
  useEffect(() => {
    const loaded = loadAlertState(storage, instrument, providerId)?.alerts ?? []
    setAlerts(loaded)
    syncAlertSequence(loaded)
    prevPriceRef.current = null
  }, [storage, instrument, providerId])

  /**
   * Única evaluación (plan `alerts-background-plan.md`, D2): la llaman el
   * effect de la serie y `onPrice` (stream). Comparten `prevPriceRef` — tras un
   * tick, el effect ve `prev === next` y no re-evalúa — y el filtro
   * `status === 'active'` descarta las ya disparadas: sin doble disparo.
   */
  function evaluate(next: number): void {
    const prev = prevPriceRef.current
    prevPriceRef.current = next
    // Primera pasada (sin baseline) o precio sin mover: no hay "precio nuevo".
    if (prev === null || prev === next) return

    const crossed = alerts.filter(
      (alert) => alert.status === 'active' && crossesAlert(prev, next, alert.price),
    )
    if (crossed.length === 0) return

    const now = Date.now()
    const fired = new Set(crossed)
    const updated = alerts.map((alert) => (fired.has(alert) ? alert.triggered(now) : alert))
    setAlerts(updated)
    persist(updated)
    for (const alert of crossed) onTriggeredRef.current(alert)
  }

  // Evaluación con cada precio nuevo de la serie (D4): imports, descargas y
  // baseline. Deps solo de `candles`: sin precio nuevo no hay nada que evaluar.
  useEffect(() => {
    const last = candles[candles.length - 1]
    if (last === undefined) return
    evaluate(last.close)
    // `evaluate` se captura del render en que corre —alerts/par actuales—;
    // `onPrice` se sirve de la última vía ref (ver retorno).
  }, [candles])

  const addAlert = (price: number): void => {
    let alert: PriceAlert
    try {
      alert = PriceAlert.of(price, nextAlertId(), Date.now())
    } catch {
      return // precio inválido: el menú solo ofrece precios reales de la escala
    }
    const next = [...alerts, alert]
    setAlerts(next)
    persist(next)
    requestAlertPermission()
  }

  const removeAlert = (id: string): void => {
    const next = alerts.filter((alert) => alert.id !== id)
    if (next.length === alerts.length) return
    setAlerts(next)
    persist(next)
  }

  const rearmAlert = (id: string): void => {
    const next = alerts.map((alert) => (alert.id === id ? alert.rearmed() : alert))
    if (next.every((alert, index) => alert === alerts[index])) return
    setAlerts(next)
    persist(next)
  }

  const onPrice = (price: number): void => evaluate(price)

  return { alerts, addAlert, removeAlert, rearmAlert, onPrice }
}
