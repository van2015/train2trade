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

export interface FetchOptions {
  /** Se dispara **sincrónico con el plan** (antes de la primera página). */
  onPlanned?: (planned: number) => void
  /**
   * Pide el rango **entero aunque esté cubierto** (plan `force-refetch-plan.md`,
   * D2): el planificador ve el repositorio vacío. No borra nada — el upsert
   * del repositorio reemplaza lo existente y añade lo que falte, de modo que un
   * fallo a mitad de pasada nunca deja el rango peor de como estaba.
   */
  force?: boolean
}

/**
 * Peticiones en vuelo compartidas: dos pasadas no piden el mismo trozo a la vez.
 * El dedup está **alcance del repositorio** (una clave por objeto): la página
 * en vuelo se guarda en su destino, así que dos fuentes con el mismo rango
 * —otro repositorio, otro proveedor— no pueden compartir la promesa, o el
 * segundo destino se quedaría sin datos.
 */
const inFlightByRepository = new WeakMap<object, Map<string, Promise<number>>>()

/** Páginas descargadas a la vez: una pasada completa cabe en≈ 1 RTT. */
export const MAX_PARALLEL_PAGES = 5

/**
 * Descarga compartida (plan `window-pagination-plan.md`, D1/D6): lee el
 * repositorio, planifica los huecos del rango y baja las páginas en **paralelo
 * acotado** (`MAX_PARALLEL_PAGES` a la vez) hasta cubrirlos — el recuento lo
 * decide lo que falta, no una constante (D3). El primer fallo corta el
 * lanzamiento; las páginas ya en vuelo terminan y guardan (D10). No recarga ni
 * pone status: lo deciden los llamantes.
 *
 * `options.onPlanned` se dispara **sincrónicamente con el plan** (antes de la
 * primera página y sin planificar dos veces): el llamante decide así su estado
 * —p. ej. la ventana solo enciende `busy` si va a haber peticiones—. Con
 * `options.force` se pide el rango entero aunque esté cubierto (D2 del plan
 * `force-refetch-plan.md`).
 */
export async function fetchMissing(
  deps: FetchDeps,
  range: TimeRange,
  options: FetchOptions = {},
): Promise<FetchOutcome> {
  let planned = 0
  let loaded = 0
  let requests: TimeRange[] = []
  try {
    const wanted = clampToPresent(range)
    if (wanted === null) return { planned, loaded }

    const available = await deps.repository.find(deps.instrument, deps.timeframe)
    requests = planWindowRequests(wanted, available, deps.timeframe, deps.provider.pageSize, {
      force: options.force,
    })
    planned = requests.length
    options.onPlanned?.(planned)
    if (requests.length === 0) return { planned, loaded }
  } catch (error) {
    // Repo ilegible o rango invertido: el fallo no llega suelto a la UI.
    return { planned, loaded, error }
  }

  // Paralelo acotado: cada worker toma la siguiente página al terminar la
  // anterior, y el primer fallo corta el lanzamiento (las ya en vuelo terminan
  // y guardan — `loaded` suma solo las que cerraron bien, D10).
  let failure: unknown
  let next = 0
  const worker = async (): Promise<void> => {
    while (failure === undefined) {
      const index = next
      next += 1
      const request = requests[index]
      if (request === undefined) return
      try {
        // En dos pasos: en `loaded += await …` el operador lee `loaded` ANTES
        // del await, y con workers en paralelo todas leerían el mismo valor
        // (lost update) — la suma debe evaluarse después de esperar.
        const count = await loadPage(deps, request, (error) => {
          failure ??= error
        })
        loaded += count
      } catch (error) {
        failure ??= error
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(MAX_PARALLEL_PAGES, requests.length) }, () => worker()),
  )
  return failure === undefined ? { planned, loaded } : { planned, loaded, error: failure }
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

/**
 * Descarga un trozo y lo guarda; misma clave **y mismo repositorio** → misma
 * promesa compartida. `onFailure` se dispara **en cuanto** falla (red o cuota),
 * no cuando el worker reanuda: así el corte de lanzamiento ocurre antes de que
 * otro worker pida la siguiente página.
 */
function loadPage(
  deps: FetchDeps,
  range: TimeRange,
  onFailure: (error: unknown) => void,
): Promise<number> {
  const { instrument, timeframe, repository, provider } = deps
  const inFlight = inFlightFor(repository)
  const key = `${instrument}|${timeframe}|${range.from}|${range.to}`
  const pending = inFlight.get(key)
  if (pending !== undefined) return pending

  const task = provider
    .getCandles(instrument, timeframe, range)
    .then(async (fetched) => {
      await repository.save(instrument, timeframe, fetched)
      return fetched.length
    })
    .catch((error: unknown) => {
      onFailure(error)
      throw error
    })
    .finally(() => {
      inFlight.delete(key)
    })
  inFlight.set(key, task)
  return task
}

/** Mapa de claves en vuelo de un repositorio (se crea en el primer uso). */
function inFlightFor(repository: object): Map<string, Promise<number>> {
  const existing = inFlightByRepository.get(repository)
  if (existing !== undefined) return existing
  const created = new Map<string, Promise<number>>()
  inFlightByRepository.set(repository, created)
  return created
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
