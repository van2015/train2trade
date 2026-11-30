import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { planWindowRequests } from '@/api/windowFetch'
import type { Timeframe } from '@/domain/candles/timeframe'
import { describeError } from '@/domain/errors'
import type { Instrument } from '@/domain/instruments/instrument'
import type { CandleRepository } from '@/storage/candleRepository'

/**
 * Lo que necesita `fetchMissing` para rellenar un rango: la forma de
 * `MarketDataSource` (el puntero es el mismo para la ventana y para el botón).
 */
export interface FetchDeps {
  instrument: Instrument
  timeframe: Timeframe
  repository: Pick<CandleRepository, 'find' | 'save'>
  provider: MarketDataProvider
}

export interface FetchOutcome {
  /** Peticiones planificadas; `0` ⇒ no había nada que pedir (sin status para el llamante). */
  planned: number
  /** Velas guardadas en esta pasada. */
  loaded: number
  /** Primer error que paró la pasada; las páginas anteriores ya están guardadas. */
  error?: unknown
}

/** Peticiones en vuelo compartidas: dos pasadas no piden el mismo trozo a la vez. */
const inFlight = new Map<string, Promise<number>>()

/**
 * Descarga compartida (plan `window-pagination-plan.md`, D1/D6): lee el
 * repositorio, planifica los huecos del rango y baja página a página hasta
 * cubrirlos o hasta el primer fallo — el recuento lo decide lo que falta, no
 * una constante (D3). No recarga ni pone status: lo deciden los llamantes (D10).
 *
 * `onPlanned` se dispara **sincrónicamente con el plan** (antes de la primera
 * página y sin planificar dos veces): el llamante decide así su estado —p. ej.
 * la ventana solo enciende `busy` si va a haber peticiones—.
 */
export async function fetchMissing(
  deps: FetchDeps,
  range: TimeRange,
  onPlanned?: (planned: number) => void,
): Promise<FetchOutcome> {
  let planned = 0
  let loaded = 0
  try {
    const wanted = clampToPresent(range)
    if (wanted === null) return { planned, loaded }

    const available = deps.repository.find(deps.instrument, deps.timeframe)
    const requests = planWindowRequests(wanted, available, deps.timeframe)
    planned = requests.length
    onPlanned?.(planned)
    if (requests.length === 0) return { planned, loaded }
    for (const request of requests) {
      loaded += await loadPage(deps, request)
    }
    return { planned, loaded }
  } catch (error) {
    // Repo ilegible, rango invertido, red o cuota: el fallo no llega suelto a la UI.
    return { planned, loaded, error }
  }
}

/**
 * D8: nada de tiempo futuro — `to` no pasa de ahora y un rango que empieza en
 * el futuro no tiene nada que pedir. Un `to` sin decidir pasa al planificador.
 */
function clampToPresent(range: TimeRange): TimeRange | null {
  if (range.to === undefined) return range
  const to = Math.min(range.to, Date.now())
  if (range.from !== undefined && range.from > to) return null
  return { ...range, to }
}

/** Descarga un trozo y lo guarda; misma clave → misma promesa compartida. */
function loadPage(deps: FetchDeps, range: TimeRange): Promise<number> {
  const { instrument, timeframe, repository, provider } = deps
  const key = `${instrument}|${timeframe}|${range.from}|${range.to}`
  const pending = inFlight.get(key)
  if (pending !== undefined) return pending

  const task = provider
    .getCandles(instrument, timeframe, range)
    .then((fetched) => {
      repository.save(instrument, timeframe, fetched)
      return fetched.length
    })
    .finally(() => {
      inFlight.delete(key)
    })
  inFlight.set(key, task)
  return task
}

/** Mensaje de un fallo de `fetchMissing`: la cuota se traduce a una salida accionable. */
export function describeFetchError(error: unknown, loaded: number): string {
  if (isQuotaError(error)) {
    return `Almacenamiento lleno: se han guardado ${loaded} velas; libera espacio (p. ej. borra un instrumento sin uso)`
  }
  return describeError(error)
}

/** No se usa `instanceof`: no todos los navegadores exponen la cuota como `Error`. */
function isQuotaError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'QuotaExceededError'
  )
}
