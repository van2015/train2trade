import { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'
import { PriceAlert } from '@/domain/alerts/priceAlert'

/**
 * Estado de alertas de un par (plan `price-alerts-plan.md`, D3): una entrada
 * por `par:proveedor` en localStorage — `ui:alert-state:BTC/USDT:binance`.
 * Tolerancia al patrón `chartUiStorage`: JSON roto o versión desconocida ⇒
 * `null` (defaults); una alerta inválida se descarta sin tirar la lista.
 */
const PREFIX = 'ui:alert-state:'

/** Versión del esquema: distinta ⇒ la entrada se descarta. */
const SCHEMA_VERSION = 1

export interface StoredAlertState {
  v: 1
  alerts: readonly PriceAlert[]
}

/** Clave de la entrada: `ui:alert-state:{instrumento}:{proveedor}` (D3). */
export function alertStateKey(instrument: Instrument, provider: ProviderId): string {
  return `${PREFIX}${instrument.toString()}:${provider}`
}

/** Estado persistido a partir de las alertas vivas. */
export function buildAlertState(alerts: readonly PriceAlert[]): StoredAlertState {
  return { v: SCHEMA_VERSION, alerts }
}

/** Carga el estado del par; sin entrada o ilegible ⇒ `null` (sin alertas). */
export function loadAlertState(
  storage: Storage | null,
  instrument: Instrument,
  provider: ProviderId,
): StoredAlertState | null {
  if (storage === null) return null
  try {
    const raw = storage.getItem(alertStateKey(instrument, provider))
    if (raw === null) return null
    return parseAlertState(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Escribe el estado del par; cualquier fallo (cuota, modo privado) ⇒ no-op. */
export function saveAlertState(
  storage: Storage | null,
  key: string,
  state: StoredAlertState,
): void {
  if (storage === null) return
  try {
    storage.setItem(key, JSON.stringify(state))
  } catch {
    // Storage no disponible: la UI sigue con el estado en memoria.
  }
}

function parseAlertState(value: unknown): StoredAlertState | null {
  if (value === null || typeof value !== 'object' || !('v' in value)) return null
  const record = value as { v?: unknown; alerts?: unknown }
  if (record.v !== SCHEMA_VERSION) return null
  if (!Array.isArray(record.alerts)) return null
  return {
    v: SCHEMA_VERSION,
    alerts: record.alerts.map((entry) => PriceAlert.from(entry)).filter(isNotNull),
  }
}

function isNotNull<T>(value: T | null): value is T {
  return value !== null
}
