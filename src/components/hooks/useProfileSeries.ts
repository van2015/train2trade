import { useEffect, useMemo, useState } from 'react'
import { fetchMissing, type FetchDeps } from '@/components/hooks/fetchMissing'
import type { VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import { resolveProfileWindow } from '@/domain/volumeProfile/profileTimeframe'

/** Lo necesario para pedir y leer las series de los perfiles (el TF lo decide cada plan). */
export type ProfileSeriesSource = Omit<FetchDeps, 'timeframe'>

export interface ProfileSeriesDeps {
  source: ProfileSeriesSource
  profiles: readonly VolumeProfileSpec[]
  /** Velas expuestas de la ventana: con ellas se recorta el futuro (D6). */
  exposed: readonly Candle[]
  /** Solo la pestaña Gráfico activa con perfiles (D8). */
  enabled: boolean
}

/** Ventana efectiva de un perfil: `[from, to]` (inclusivo) + temporalidad de cálculo. */
interface ProfilePlan {
  spec: VolumeProfileSpec
  from: number
  to: number
  timeframe: Timeframe
}

/**
 * Series FRVP de datos finos (plan `frvp-lower-timeframe-plan.md`, D1/D2/D6):
 * por cada rango dibujado, la serie de su **temporalidad de cálculo** — la elige
 * `resolveProfileWindow` solo según la longitud del rango, nunca el TF visible,
 * que es lo que hace invariante el histograma— descargada bajo demanda con
 * `fetchMissing` (solo huecos, ≤ 5000 velas, dedup en vuelo) y leída del
 * repositorio (D4).
 *
 * Un perfil sin serie (fetch fallido, proveedor sin ese histórico, rango en el
 * hueco) **no entra en el mapa**: quien pinta decide el fallback a las velas
 * del gráfico (D7). El resultado es un estado nuevo por pasada completa — sin
 * series a medias ni pisotones entre perfiles.
 */
export function useProfileSeries({
  source,
  profiles,
  exposed,
  enabled,
}: ProfileSeriesDeps): ReadonlyMap<string, readonly Candle[]> {
  const { instrument, repository, provider } = source
  const [series, setSeries] = useState<ReadonlyMap<string, readonly Candle[]>>(new Map())

  const plans = useMemo(
    () => (enabled ? planProfiles(profiles, exposed) : []),
    [enabled, profiles, exposed],
  )
  // Clave serializada: los ticks del feed renuevan `exposed` (y rehacen `plans`)
  // pero no esta cadena, así que el efecto no vuelve a correr ni a pedir nada.
  const planKey = plans
    .map((plan) => `${plan.spec.id}|${plan.timeframe.code}|${plan.from}|${plan.to}`)
    .join(';')
  const sourceKey = `${instrument.toString()}|${planKey}`

  useEffect(() => {
    if (planKey === '') {
      setSeries(new Map())
      return
    }
    let alive = true
    void (async () => {
      const next = new Map<string, readonly Candle[]>()
      for (const plan of plans) {
        // Secuencial entre perfiles: `fetchMissing` ya hace ≤ 5 páginas en
        // paralelo, así que el techo global de peticiones se mantiene.
        const candles = await loadPlan(source, plan)
        if (!alive) return
        if (candles.length > 0) next.set(plan.spec.id, candles)
      }
      if (alive) setSeries(next)
    })()
    return () => {
      alive = false
    }
    // `plans`/`source` viajan en el closure, pero su contenido ya está en
    // `sourceKey` (mismo plan ⇒ misma pasada) y `repository`/`provider` son
    // objetos estables del arranque; meter sus identidades dispararía el
    // efecto en cada tick.
  }, [sourceKey, repository, provider])

  return series
}

/** Ventana efectiva por perfil: recorte anti-futuro (D6) + temporalidad (D2). */
function planProfiles(
  profiles: readonly VolumeProfileSpec[],
  exposed: readonly Candle[],
): ProfilePlan[] {
  const exposedEnd = exposed[exposed.length - 1]?.time
  if (exposedEnd === undefined) return []

  const plans: ProfilePlan[] = []
  for (const spec of profiles) {
    const end = clampEnd(spec.toExclusive, exposed, exposedEnd)
    if (end <= spec.from) continue
    const window = resolveProfileWindow(spec.from, end)
    plans.push({ spec, from: window.from, to: window.toExclusive - 1, timeframe: window.timeframe })
  }
  return plans
}

/**
 * Fin del periodo recortado a lo conocido: si termina a la altura o antes de
 * la última vela expuesta no se toca; si la rebasa, se corta en el fin del
 * **periodo de esa última vela** (su anchura). Cortar en su apertura dejaría
 * fuera la cola de la última vela visible y reintroduciría el corte del borde
 * derecho que `toExclusive` viene a arreglar.
 */
function clampEnd(toExclusive: number, exposed: readonly Candle[], exposedEnd: number): number {
  if (toExclusive <= exposedEnd) return toExclusive
  return Math.min(toExclusive, exposedEnd + exposureStep(exposed))
}

/** Anchura de vela de la serie expuesta: el hueco positivo menor (tolerante a huecos). */
function exposureStep(exposed: readonly Candle[]): number {
  let step = Number.POSITIVE_INFINITY
  for (let index = 1; index < exposed.length; index += 1) {
    const current = exposed[index]
    const previous = exposed[index - 1]
    if (current === undefined || previous === undefined) continue
    const gap = current.time - previous.time
    if (gap > 0 && gap < step) step = gap
  }
  return Number.isFinite(step) ? step : 1
}

/** Descarga lo que falte del plan y devuelve su serie; cualquier fallo → `[]` (D10). */
async function loadPlan(
  source: ProfileSeriesSource,
  plan: ProfilePlan,
): Promise<readonly Candle[]> {
  const range = { from: plan.from, to: plan.to }
  try {
    await fetchMissing({ ...source, timeframe: plan.timeframe }, range)
    return await source.repository.find(source.instrument, plan.timeframe, range)
  } catch {
    // Sin serie el perfil se pinta con las velas del gráfico (D7); el render
    // no debe tumbarse por una descarga de perfil.
    return []
  }
}
