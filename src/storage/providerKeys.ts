import type { ProviderKeys } from '@/domain/providers/providerId'
import { isProviderId } from '@/domain/providers/providerId'

/**
 * API keys del usuario por proveedor (plan `live-feed-plan.md`, D8/D12): un
 * blob JSON en una clave propia de localStorage — diminuta y sobrevive aunque
 * la cuota de velas esté llena. Cualquier fallo o forma desconocida degrada a
 * `{}`; las keys no salen del navegador salvo hacia el proveedor que las
 * requiera.
 */
const KEYS_KEY = 'ui:provider-keys'

/** Devuelve las keys guardadas, o `{}` si no hay o no se pueden leer. */
export function loadProviderKeys(storage: Storage | null): ProviderKeys {
  if (storage === null) return {}
  try {
    const raw = storage.getItem(KEYS_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    return isProviderKeys(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Persiste las keys; un fallo (cuota, modo privado) las deja solo en memoria. */
export function saveProviderKeys(storage: Storage | null, keys: ProviderKeys): void {
  if (storage === null) return
  try {
    storage.setItem(KEYS_KEY, JSON.stringify(keys))
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}

/** Forma válida del blob: objeto con valores string de ids de proveedor conocidos. */
function isProviderKeys(value: unknown): value is ProviderKeys {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(
    ([key, entry]) => isProviderId(key) && typeof entry === 'string',
  )
}
