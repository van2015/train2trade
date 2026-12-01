import type { CandleStoreId } from '@/storage/candleRepository'

/**
 * Elección del proveedor de velas (selector en la UI): se persiste en una
 * clave propia de localStorage — diminuta y sobrevive aunque la cuota de
 * velas esté llena. Cualquier fallo o valor desconocido degrada al default.
 */
const STORE_KEY = 'ui:candle-store'

/**
 * Proveedor por defecto: IndexedDB (el motivo de existir del selector es
 * superar la cuota de localStorage; los datos locales siguen intactos y se
 * recuperan eligiendo `'storage'`).
 */
export const DEFAULT_CANDLE_STORE: CandleStoreId = 'indexeddb'

/** Devuelve la elección persistida, o el default si no hay o no se puede leer. */
export function loadCandleStore(storage: Storage | null): CandleStoreId {
  if (storage === null) return DEFAULT_CANDLE_STORE
  try {
    const raw = storage.getItem(STORE_KEY)
    return raw === 'storage' || raw === 'indexeddb' ? raw : DEFAULT_CANDLE_STORE
  } catch {
    return DEFAULT_CANDLE_STORE
  }
}

/** Persiste la elección; un fallo (cuota, modo privado) la deja solo en memoria. */
export function saveCandleStore(storage: Storage | null, id: CandleStoreId): void {
  if (storage === null) return
  try {
    storage.setItem(STORE_KEY, id)
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}
