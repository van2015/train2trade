import { CorruptedStorageError } from '@/storage/errors'

/**
 * Operaciones compartidas sobre el `Storage` inyectado: claves por prefijo,
 * borrado y parseo de JSON. Los tres repositorios conviven en el mismo
 * localStorage (`candles:`, `strategies:`, `experiments:`), así que el barrido
 * por prefijo y la conversión a `CorruptedStorageError` tienen fuente única.
 */

/** Claves del almacén en orden de inserción. */
export function storeKeys(storage: Storage): string[] {
  const keys: string[] = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key !== null) keys.push(key)
  }
  return keys
}

/** Claves con el prefijo dado, en orden de inserción. */
export function prefixedKeys(storage: Storage, prefix: string): string[] {
  return storeKeys(storage).filter((key) => key.startsWith(prefix))
}

/** `JSON.parse` de un valor almacenado; inválido → `CorruptedStorageError`. */
export function parseStoredJson(raw: string, key: string): unknown {
  try {
    return JSON.parse(raw)
  } catch (error) {
    throw new CorruptedStorageError('el JSON no es válido', key, error)
  }
}

/** Borra la clave; `true` si existía. */
export function removeStored(storage: Storage, key: string): boolean {
  const existed = storage.getItem(key) !== null
  storage.removeItem(key)
  return existed
}

/** Elimina todas las claves con el prefijo; devuelve las borradas. */
export function clearPrefix(storage: Storage, prefix: string): string[] {
  const removed = prefixedKeys(storage, prefix)
  for (const key of removed) storage.removeItem(key)
  return removed
}
