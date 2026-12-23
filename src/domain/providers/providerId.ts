/**
 * Identidad de un proveedor de datos de mercado — primera semilla del modelo
 * `Exchange` de §2 (sin clase `Exchange` todavía). La consumen `src/api` (ids
 * de `MarketDataProvider`) y `src/storage` (claves de velas y catálogo).
 */
export type ProviderId = 'binance' | 'bybit' | 'bitget' | 'simplefx'

/** Proveedores disponibles, en el orden en que los ofrece la UI. */
export const PROVIDER_IDS: readonly ProviderId[] = ['binance', 'bybit', 'bitget', 'simplefx']

/** Proveedor por defecto: arranque y cualquier valor persistido desconocido. */
export const DEFAULT_PROVIDER: ProviderId = 'binance'

/** true si `value` es un id del registro de proveedores. */
export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value)
}

/**
 * API keys del usuario por proveedor (plan `live-feed-plan.md`): tipo puro —
 * lo consumen `storage/providerKeys` (persistencia) y
 * `api/providerRegistry` (inyección) sin acoplarlos entre sí.
 */
export type ProviderKeys = Partial<Record<ProviderId, string>>
