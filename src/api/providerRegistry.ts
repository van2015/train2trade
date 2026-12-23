import type { MarketDataProvider } from '@/api/marketDataProvider'
import { BinanceProvider } from '@/api/binance/binanceProvider'
import { BitgetProvider } from '@/api/bitget/bitgetProvider'
import { SimpleFXProvider } from '@/api/simplefx/simplefxProvider'
import { BybitProvider } from '@/api/bybit/bybitProvider'
import type { ProviderId, ProviderKeys } from '@/domain/providers/providerId'

/**
 * Entrada del registro de proveedores (plan `live-feed-plan.md`, D7): la UI
 * solo ve etiquetas y requisitos; las instancias se construyen con `create`
 * inyectando la key del usuario cuando la haya (los actuales la ignoran —
 * sus datos y su WS son públicos, D2).
 */
export interface ProviderEntry {
  /** Etiqueta del selector en la UI. */
  label: string
  /** true ⇒ la UI exige key para usar el proveedor (hoy: false en ambos). */
  requiresApiKey: boolean
  create(options?: { apiKey?: string }): MarketDataProvider
}

/**
 * Fuente de verdad del listado de proveedores: añadir uno es sumar su clase
 * en `src/api/{nombre}/` + esta entrada + `ProviderId` (mismo paso que en el
 * plan `multi-provider-plan.md`).
 */
export const PROVIDER_REGISTRY: Record<ProviderId, ProviderEntry> = {
  binance: {
    label: 'Binance',
    requiresApiKey: false,
    // La key se acepta para el inyectado genérico; los endpoints públicos de
    // Binance no la usan (D2) — la consume el proveedor que la requiera.
    create: (options = {}) => new BinanceProvider({ apiKey: options.apiKey }),
  },
  bybit: {
    label: 'Bybit',
    requiresApiKey: false,
    create: (options = {}) => new BybitProvider({ apiKey: options.apiKey }),
  },
  bitget: {
    label: 'Bitget',
    requiresApiKey: false,
    create: (options = {}) => new BitgetProvider({ apiKey: options.apiKey }),
  },
  simplefx: {
    label: 'SimpleFX',
    // Datos públicos (`security: []` en la spec, verificado en vivo): la key
    // se acepta y no se usa (plan `simplefx-provider-plan.md`, D2).
    requiresApiKey: false,
    create: (options = {}) => new SimpleFXProvider({ apiKey: options.apiKey }),
  },
}

/**
 * Instancias del registro con las keys vigentes (plan `live-feed-plan.md`, D7):
 * es la función que `App` memoiza — cambiar una key reconstruye los
 * proveedores y el feed en vivo se re-suscribe.
 */
export function createProviders(keys: ProviderKeys): Record<ProviderId, MarketDataProvider> {
  return {
    binance: PROVIDER_REGISTRY.binance.create({ apiKey: keys.binance }),
    bybit: PROVIDER_REGISTRY.bybit.create({ apiKey: keys.bybit }),
    bitget: PROVIDER_REGISTRY.bitget.create({ apiKey: keys.bitget }),
    simplefx: PROVIDER_REGISTRY.simplefx.create({ apiKey: keys.simplefx }),
  }
}
