import { useCallback, useEffect, useRef } from 'react'
import {
  buildPairChartUi,
  buildSessionChartUi,
  pairChartKey,
  savePairChartUi,
  saveSessionChartUi,
  type ChartUiPieces,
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
 * Único escritor del estado del gráfico (plan `chart-persistence-plan.md`, D7
 * + `pair-chart-state-plan.md`, D6): agrupa los cambios en una escritura con
 * debounce y hace `flush` en `pagehide` y al desmontar, para que cerrar la
 * pestaña no pierda el último cambio. Escribe **dos claves** — la sesión
 * global (`ui:chart-state`) y el contenido del par (`ui:pair-state:…`) — con
 * el mismo estado renderizado. **`flush()`** escribe ya lo pendiente sin
 * esperar al debounce: los handlers de cambio de par/proveedor lo llaman antes
 * del `setState`, cuando la memoria todavía es el par anterior (D6). Sin
 * storage no se escribe nada.
 */
export function useChartUiPersistence({ storage, pieces }: UseChartUiPersistenceOptions): {
  flush: () => void
} {
  const session = buildSessionChartUi(pieces)
  const pair = buildPairChartUi(pieces)
  const key = pairChartKey(pieces.instrument, pieces.providerId)
  // El efecto se engancha a lo serializado: cambia el contenido (y la clave),
  // no la identidad del objeto (los rangos y el slice se recrean en cada render).
  const payload = JSON.stringify([key, session, pair])

  const stateRef = useRef({ session, pair, key })
  stateRef.current = { session, pair, key }
  const storageRef = useRef(storage)
  storageRef.current = storage
  /** Hay un cambio agendado sin escribir (lo consume el flush). */
  const pendingRef = useRef(false)
  const firstRunRef = useRef(true)

  const save = useCallback(() => {
    const target = storageRef.current
    if (target === null) return
    pendingRef.current = false
    const { session, pair, key } = stateRef.current
    saveSessionChartUi(target, session)
    savePairChartUi(target, key, pair)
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
    const flushIfPending = () => {
      if (pendingRef.current) save()
    }
    window.addEventListener('pagehide', flushIfPending)
    return () => {
      window.removeEventListener('pagehide', flushIfPending)
      flushIfPending()
    }
  }, [save])

  /** Escribe lo pendiente ya mismo (clave y estado vigentes). */
  const flush = useCallback(() => {
    if (pendingRef.current) save()
  }, [save])

  return { flush }
}
