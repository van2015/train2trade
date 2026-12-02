import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BinanceProvider } from '@/api/binance/binanceProvider'
import type { CandleRepository, CandleStoreId } from '@/storage/candleRepository'
import { IndexedDbCandleRepository } from '@/storage/indexedDbCandleRepository'
import { StorageCandleRepository } from '@/storage/storageCandleRepository'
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

// Los dos proveedores de velas tras el mismo contrato; cuál está activo decide
// la UI (selector «Almacenamiento» en Datos, persistido en `ui:candle-store`).
const repositories: Record<CandleStoreId, CandleRepository> = {
  storage: new StorageCandleRepository(window.localStorage),
  indexeddb: new IndexedDbCandleRepository(),
}

createRoot(container).render(
  <StrictMode>
    <App
      repositories={repositories}
      provider={new BinanceProvider()}
      experiments={new ExperimentRepository(window.localStorage)}
      strategies={strategies}
    />
  </StrictMode>,
)
