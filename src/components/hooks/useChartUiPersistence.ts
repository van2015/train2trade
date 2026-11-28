import { useCallback, useEffect, useRef } from 'react'
import {
  buildStoredChartUi,
  saveChartUi,
  type ChartUiPieces,
  type StoredChartUi,
} from '@/components/utils/chartUiStorage'

/** Milisegundos sin cambios antes de escribir: el pan/zoom emite por frame (D7). */
const DEBOUNCE_MS = 300

export interface UseChartUiPersistenceOptions {
  /** Almacén ya resuelto (`null` ⇒ la UI vive solo en memoria). */
  storage: Storage | null
  /** Estado vivo de la vista de análisis a persistir. */
  pieces: ChartUiPieces
}

/**
 * Único escritor del estado del gráfico (plan `chart-persistence-plan.md`, D7):
 * agrupa los cambios en una escritura con debounce y hace `flush` en `pagehide`
 * y al desmontar, para que cerrar la pestaña no pierda el último cambio. Sin
 * storage no se escribe nada.
 */
export function useChartUiPersistence({ storage, pieces }: UseChartUiPersistenceOptions): void {
  const state = buildStoredChartUi(pieces)
  // El efecto se engancha a lo serializado: cambia el contenido, no la identidad
  // del objeto (los rangos y el slice se recrean en cada render).
  const payload = JSON.stringify(state)

  const stateRef = useRef<StoredChartUi>(state)
  stateRef.current = state
  const storageRef = useRef(storage)
  storageRef.current = storage
  /** Hay un cambio agendado sin escribir (lo consume el flush). */
  const pendingRef = useRef(false)
  const firstRunRef = useRef(true)

  const save = useCallback(() => {
    const target = storageRef.current
    if (target === null) return
    pendingRef.current = false
    saveChartUi(target, stateRef.current)
  }, [])

  // Escritura con debounce: el arranque solo carga, no reescribe lo leído.
  useEffect(() => {
    const firstRun = firstRunRef.current
    firstRunRef.current = false
    if (storage === null || firstRun) return
    pendingRef.current = true
    const timer = setTimeout(() => {
      if (pendingRef.current) save()
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [payload, storage, save])

  // Flush en pagehide y al desmontar: cierra la pestaña con lo pendiente (R5).
  useEffect(() => {
    const flush = () => {
      if (pendingRef.current) save()
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [save])
}
