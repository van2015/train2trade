import { DEFAULT_PROVIDER, isProviderId, type ProviderId } from '@/domain/providers/providerId'

/**
 * Elección del proveedor de datos (selector en la UI): se persiste en una
 * clave propia de localStorage — diminuta y sobrevive aunque la cuota de
 * velas esté llena. Cualquier fallo o valor desconocido degrada al default.
 */
const PROVIDER_KEY = 'ui:market-provider'

/** Devuelve la elección persistida, o el default si no hay o no se puede leer. */
export function loadProviderChoice(storage: Storage | null): ProviderId {
  if (storage === null) return DEFAULT_PROVIDER
  try {
    const raw = storage.getItem(PROVIDER_KEY)
    return isProviderId(raw) ? raw : DEFAULT_PROVIDER
  } catch {
    return DEFAULT_PROVIDER
  }
}

/** Persiste la elección; un fallo (cuota, modo privado) la deja solo en memoria. */
export function saveProviderChoice(storage: Storage | null, provider: ProviderId): void {
  if (storage === null) return
  try {
    storage.setItem(PROVIDER_KEY, provider)
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}
