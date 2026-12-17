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
}

/**
 * Alertas de precio (plan `price-alerts-plan.md`, D3/D4/D7): estado, **clave
 * por `par:proveedor`** y evaluación con **cada precio nuevo** — el efecto
 * compara el último cierre con el anterior (`crossesAlert`); la primera pasada
 * (montar o cambiar de par) solo fija el precio base sin evaluar (D4). Una
 * alerta dispara una sola vez (`active → triggered`); nada lanza hacia la UI:
 * la persistencia degrada a no-op y los errores de notificación los traga
 * `priceNotification`.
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

  // Evaluación con cada precio nuevo (D4): el último cierre de la serie.
  useEffect(() => {
    const last = candles[candles.length - 1]
    if (last === undefined) return
    const prev = prevPriceRef.current
    prevPriceRef.current = last.close
    // Primera pasada (sin baseline) o precio sin mover: no hay "precio nuevo".
    if (prev === null || prev === last.close) return

    const crossed = alerts.filter(
      (alert) => alert.status === 'active' && crossesAlert(prev, last.close, alert.price),
    )
    if (crossed.length === 0) return

    const now = Date.now()
    const fired = new Set(crossed)
    const next = alerts.map((alert) => (fired.has(alert) ? alert.triggered(now) : alert))
    setAlerts(next)
    persist(next)
    for (const alert of crossed) onTriggeredRef.current(alert)
    // `alerts` en deps: tras setAlerts el effect re-corre con las ya
    // `triggered` — el filtro las excluye, sin bucle de disparo.
  }, [candles, alerts, instrument, providerId, storage])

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

  return { alerts, addAlert, removeAlert, rearmAlert }
}
