import { Candle } from '@/domain/candles/candle'
import { BOX_HANDLE_PX, type BoxRect } from '@/components/utils/boxCoordinates'
import type { VolumeProfileSpec } from '@/components/utils/volumeProfileData'

/** Estado del modo dibujo: sin ancla, o con el primer punto fijado. */
export type DrawingState = { phase: 'idle' } | { phase: 'anchored'; from: number }

export type DrawingEvent = { kind: 'click'; time: number } | { kind: 'cancel' }

export interface DrawingOutcome {
  state: DrawingState
  /** Rango cerrado al producirse (segundo clic), normalizado `from <= to`. */
  committed?: { from: number; to: number }
}

/**
 * Máquina del modo "añadir rango" (estilo herramienta de dibujo de TV): el
 * primer clic ancla y el segundo cierra el rango (normalizado, de modo que un
 * doble clic en la misma vela produce un perfil de una sola vela). `cancel`
 * (Escape o el botón del panel) vuelve a `idle`.
 */
export function nextDrawing(state: DrawingState, event: DrawingEvent): DrawingOutcome {
  if (event.kind === 'cancel') return { state: { phase: 'idle' } }
  if (state.phase === 'idle') return { state: { phase: 'anchored', from: event.time } }

  return {
    state: { phase: 'idle' },
    committed: {
      from: Math.min(state.from, event.time),
      to: Math.max(state.from, event.time),
    },
  }
}

/**
 * Timestamp (ms) de la vela más cercana a `time`; `null` si no hay velas.
 * En el hueco (fuera de los datos) no hay vela a la que anclar: el tiempo
 * queda **libre** (D2), igual para crear y para redimensionar.
 */
export function snapToCandle(candles: readonly Candle[], time: number): number | null {
  const first = candles[0]
  const last = candles[candles.length - 1]
  if (first === undefined || last === undefined) return null
  if (time < first.time || time > last.time) return time

  let best: number | null = null
  let bestDistance = Infinity
  for (const candle of candles) {
    const distance = Math.abs(candle.time - time)
    if (distance < bestDistance) {
      bestDistance = distance
      best = candle.time
    }
  }
  return best
}

let profileSequence = 0

/** Id de perfil único de la sesión (evita `crypto.randomUUID` en jsdom). */
export function nextProfileId(): string {
  profileSequence += 1
  return `vp${profileSequence}`
}

/**
 * Adelanta el contador por encima de los ids restaurados del storage: un `vp3`
 * viejo no puede colisionar con el `vp3` de esta sesión. Solo sube: bajar
 * reutilizaría un id ya entregado.
 */
export function syncProfileSequence(ids: readonly string[]): void {
  profileSequence = Math.max(
    profileSequence,
    ...ids.map(profileNumber).filter((number) => number > 0),
  )
}

/** Sufijo numérico de un id `vp<n>`; `0` si no sigue el patrón. */
function profileNumber(id: string): number {
  if (!id.startsWith('vp')) return 0
  const suffix = id.slice('vp'.length)
  return /^\d+$/.test(suffix) ? Number(suffix) : 0
}

/** Extremo del rango bajo el punto (`null` si está fuera de la caja del perfil). */
export function profileEdgeAt(
  rect: BoxRect,
  x: number,
  y: number,
  tolerance: number = BOX_HANDLE_PX / 2,
): 'from' | 'to' | null {
  if (y < rect.y - tolerance || y > rect.y + rect.height + tolerance) return null
  if (Math.abs(x - rect.x) <= tolerance) return 'from'
  if (Math.abs(x - rect.x - rect.width) <= tolerance) return 'to'
  return null
}

/**
 * Mueve un extremo del rango; no puede cruzar el opuesto: se queda pegado
 * (arrastrar el inicio más allá del fin colapsa el rango a cero).
 *
 * `anchorMs` es el ancho de la vela ancla (la temporalidad con la que se
 * snapea): al mover el extremo **final** el periodo se re-ancla con ese ancho
 * (`toExclusive = to + anchorMs`, plan `frvp-lower-timeframe-plan.md` D5);
 * mover el inicial no toca la derecha.
 */
export function resizeProfile(
  profile: VolumeProfileSpec,
  edge: 'from' | 'to',
  time: number,
  anchorMs: number,
): VolumeProfileSpec {
  if (edge === 'from') return { ...profile, from: Math.min(time, profile.to) }
  const to = Math.max(time, profile.from)
  return { ...profile, to, toExclusive: to + anchorMs }
}
