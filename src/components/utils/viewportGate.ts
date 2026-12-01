import type { TimeRange } from '@/api/marketDataProvider'

/** Silencio (ms) tras el último gesto de zoom antes de entregar el rango coalescido. */
export const ZOOM_QUIET_MS = 100

export interface ViewportGate {
  /** Rango emitido por el chart: se entrega según el gesto en curso. */
  push(range: TimeRange): void
  /** Desvincula los listeners y descarta lo pendiente. */
  unbind(): void
}

/**
 * Gate entre el viewport que reporta el chart y la ventana: un arrastre o una
 * ráfaga de zoom emiten un rango por frame y cada emisión dispararía su propia
 * petición de datos. El rango se coalesce y se entrega una sola vez, al soltar
 * el puntero o tras `ZOOM_QUIET_MS` de silencio. Sin gesto, la entrega es
 * inmediata (los cambios programáticos del chart no se retrasan).
 *
 * `click` también cierra el gesto: en el navegador llega siempre tras el
 * `pointerup`, y cierra el caso (y los tests) que sueltan solo el clic.
 */
export function bindViewportGate(
  target: HTMLElement,
  deliver: (range: TimeRange) => void,
): ViewportGate {
  let down = false
  let wheeling = false
  let pending: TimeRange | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const flush = () => {
    // El gesto de puntero manda: si sigue abajo, la entrega espera al pointerup.
    if (down) return
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    wheeling = false
    const range = pending
    pending = null
    if (range !== null) deliver(range)
  }

  const scheduleFlush = () => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      flush()
    }, ZOOM_QUIET_MS)
  }

  const onPointerDown = () => {
    down = true
  }
  const onPointerUp = () => {
    down = false
    flush()
  }
  const onClick = () => {
    down = false
    flush()
  }
  // Captura: lightweight-charts gestiona la rueda en su lienzo y un
  // stopPropagation ahí nos dejaría fuera del gesto de zoom.
  const onWheel = () => {
    wheeling = true
    scheduleFlush()
  }

  target.addEventListener('pointerdown', onPointerDown)
  target.addEventListener('click', onClick)
  target.addEventListener('wheel', onWheel, { capture: true })
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)

  return {
    push(range) {
      if (down || wheeling) {
        pending = range
        if (wheeling && !down) scheduleFlush()
        return
      }
      deliver(range)
    },
    unbind() {
      if (timer !== null) clearTimeout(timer)
      pending = null
      target.removeEventListener('pointerdown', onPointerDown)
      target.removeEventListener('click', onClick)
      target.removeEventListener('wheel', onWheel, { capture: true })
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    },
  }
}
