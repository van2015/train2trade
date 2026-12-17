import type { PriceAlert } from '@/domain/alerts/priceAlert'
import type { Instrument } from '@/domain/instruments/instrument'
import { formatChartPrice } from '@/components/utils/chartFormat'

/**
 * Notificación de alerta de precio (plan `price-alerts-plan.md`, D5/D9):
 * **degradación total** — sin API `Notification` (contexto no seguro, `file://`),
 * permiso denegado o constructor que lanza ⇒ no-op silencioso. El estado en la
 * lista del sidebar es la fuente primaria; la notificación es complemento.
 */

/** Pide permiso la primera vez (fire-and-forget, D9): nunca espera ni lanza. */
export function requestAlertPermission(): void {
  try {
    if (typeof Notification === 'undefined') return
    if (Notification.permission === 'default') void Notification.requestPermission()
  } catch {
    // Contexto sin notificaciones: la app sigue funcionando sin ellas.
  }
}

/** Lanza la notificación si hay permiso; cualquier fallo ⇒ silencio (D5). */
export function notifyPriceAlert(alert: PriceAlert, instrument: Instrument): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    new Notification(`Alerta ${instrument.toString()}`, {
      body: `Precio alcanzado ${formatChartPrice(alert.price)}`,
    })
  } catch {
    // Notificaciones bloqueadas por el navegador: ya quedó en la lista.
  }
}
