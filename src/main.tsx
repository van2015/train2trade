import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BinanceProvider } from '@/api/binance/binanceProvider'
import { BybitProvider } from '@/api/bybit/bybitProvider'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import type { ProviderId } from '@/domain/providers/providerId'
import type { CandleRepository, CandleStoreId } from '@/storage/candleRepository'
import { IndexedDbCandleRepository } from '@/storage/indexedDbCandleRepository'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
import { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'
import { ExperimentRepository } from '@/storage/experimentRepository'
import { StrategyRepository } from '@/storage/strategyRepository'
import { App } from '@/components/pages/App'
import '@/styles.css'

const container = document.getElementById('root')
if (container === null) {
  throw new Error('No se encontró el elemento #root en index.html')
}

// La demo se siembra solo si no hay ninguna estrategia persistida (§1.7).
const strategies = new StrategyRepository(window.localStorage)
strategies.seedIfEmpty()

// Registro de proveedores de datos: la fuente de verdad del listado que ofrece
// el selector de Datos (plan `multi-provider-plan.md`). Añadir un proveedor es
// sumar una clase en `src/api/` + su entrada aquí + el `ProviderId`.
const providers: Record<ProviderId, MarketDataProvider> = {
  binance: new BinanceProvider(),
  bybit: new BybitProvider(),
}

// Los dos almacenes de velas tras el mismo contrato; cuál está activo decide
// la UI (selector «Almacenamiento» en Datos, persistido en `ui:candle-store`).
// La vista acotada al proveedor activo la resuelve App con `forProvider`.
const repositories: Record<CandleStoreId, CandleRepository> = {
  storage: new StorageCandleRepository(window.localStorage),
  indexeddb: new IndexedDbCandleRepository(),
}

createRoot(container).render(
  <StrictMode>
    <App
      providers={providers}
      repositories={repositories}
      catalogRepository={new InstrumentCatalogRepository()}
      experiments={new ExperimentRepository(window.localStorage)}
      strategies={strategies}
    />
  </StrictMode>,
)
