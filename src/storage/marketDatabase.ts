/** Base de datos de datos de mercado: velas por proveedor y catálogos. */
export const MARKET_DB_NAME = 'train2trade'

/**
 * Store v1 de velas (clave sin proveedor): **legado** — queda intacto tras el
 * upgrade a v2 y nada lo lee (plan `multi-provider-plan.md`, D10).
 */
export const CANDLES_STORE = 'candles'

/** Velas con la clave compuesta por proveedor (v2). */
export const CANDLES_BY_PROVIDER_STORE = 'candlesByProvider'

/** Catálogo de activos por proveedor, una entrada por proveedor (v2). */
export const INSTRUMENTS_STORE = 'instruments'

/**
 * Abre (creándola si hace falta) la base de datos de mercado a la versión 2.
 * El upgrade **solo añade** stores — `candlesByProvider` e `instruments` — y
 * no toca el store legado `candles` (D10: sin migración). Los repositorios
 * cachean su propia conexión; los tests la abren aparte para sembrar datos.
 */
export function openMarketDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(MARKET_DB_NAME, 2)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(CANDLES_BY_PROVIDER_STORE)) {
        // Una entrada por vela bajo `[proveedor, instrumento, timeframe, time]`:
        // el orden primario sigue siendo el del par por fechas dentro de cada
        // proveedor — guardar es un `put` y las consultas, rangos de clave.
        database.createObjectStore(CANDLES_BY_PROVIDER_STORE, {
          keyPath: ['provider', 'instrument', 'timeframe', 'time'],
        })
      }
      if (!database.objectStoreNames.contains(INSTRUMENTS_STORE)) {
        database.createObjectStore(INSTRUMENTS_STORE, { keyPath: 'provider' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () =>
      reject(
        new DOMException('La base de datos está bloqueada en otra pestaña', 'InvalidStateError'),
      )
  })
}

/** Espera el resultado de una petición de IndexedDB. */
export function toPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Espera el cierre de la transacción (no solo la petición): un fallo de
 * cualquier operación — p. ej. la cuota — aborta y se propaga con su error.
 */
export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () =>
      reject(transaction.error ?? new DOMException('Transacción abortada', 'AbortError'))
  })
}
