/**
 * Estado de la barra lateral del sidebar (plan UI, T2): sección abierta y
 * colapso completo, con `Storage` inyectado, mismo patrón que los repositorios.
 * Cualquier fallo (modo privado, cuota, JSON roto) degrada a "sin preferencia".
 */
const SECTION_KEY = 'ui:sidebar-section'
const COLLAPSED_KEY = 'ui:sidebar-collapsed'

/** Devuelve la sección abierta persistida, o null si no hay o no se puede leer. */
export function loadOpenSection(storage: Storage | null): string | null {
  if (storage === null) return null
  try {
    return storage.getItem(SECTION_KEY)
  } catch {
    return null
  }
}

/** Persiste la sección abierta; `null` borra la clave (sin sección guardada). */
export function saveOpenSection(storage: Storage | null, id: string | null): void {
  if (storage === null) return
  try {
    if (id === null) storage.removeItem(SECTION_KEY)
    else storage.setItem(SECTION_KEY, id)
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}

/** ¿El sidebar está colapsado? Sin preferencia o fallo → expandido. */
export function loadSidebarCollapsed(storage: Storage | null): boolean {
  if (storage === null) return false
  try {
    return storage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

/** Persiste el colapso del sidebar (`'1'`/`'0'`); un fallo lo deja en memoria. */
export function saveSidebarCollapsed(storage: Storage | null, collapsed: boolean): void {
  if (storage === null) return
  try {
    storage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}
