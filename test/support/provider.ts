import type { MarketDataProvider } from '@/api/marketDataProvider'

/**
 * Completa un `MarketDataProvider` de test con defaults inocuos: id
 * `binance`, página de 1000 y sin velas/catálogo. Los miembros que el test
 * observa (p. ej. un `getCandles` con `vi.fn`) se pasan tal cual y el tipo
 * resultante los conserva (`MarketDataProvider & T`) para poder contar
 * llamadas sobre el mock.
 */
export function fakeProvider<T extends Partial<MarketDataProvider>>(
  overrides: T,
): MarketDataProvider & T
export function fakeProvider(): MarketDataProvider
export function fakeProvider<T extends Partial<MarketDataProvider>>(
  overrides?: T,
): MarketDataProvider & T {
  return {
    id: 'binance',
    pageSize: 1000,
    getCandles: async () => [],
    listInstruments: async () => [],
    ...overrides,
  } as MarketDataProvider & T
}
