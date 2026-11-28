import { useEffect, useState } from 'react'
import type { TimeRange } from '@/api/marketDataProvider'
import { planWindowRequests } from '@/api/windowFetch'
import { type MarketDataSource, type Status } from '@/components/hooks/useMarketData'
import type { StoredChartUi } from '@/components/utils/chartUiStorage'
import { type ChartLine, buildLines } from '@/components/utils/chartData'
import { describeError } from '@/domain/errors'
import { Candle } from '@/domain/candles/candle'

/** Vistas con ventana propia (subconjunto de `MainViewId`). */
export type WindowKind = 'chart' | 'replay' | 'testforward'

/** Tolerancia del eco chart → ventana: el chart devuelve segundos, la ventana guarda ms. */
const RANGE_TOLERANCE_MS = 1000

/** ¿Dos rangos describen el mismo viewport? (mismo extremo ± tolerancia o ambos sin decidir). */
export function equivalentRanges(a: TimeRange, b: TimeRange): boolean {
  return near(a.from, b.from) && near(a.to, b.to)
}

function near(a: number | undefined, b: number | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return Math.abs(a - b) <= RANGE_TOLERANCE_MS
}

/**
 * Estado por vista: el chart escribe su rango visible, la ventana expone lo que
 * ese tipo de vista puede pintar y es quien pide los datos que faltan.
 * Instancia estable por vista (sobrevive a los cambios de pestaña).
 */
export interface ChartWindow {
  readonly kind: WindowKind
  /** Rango visible deseado — lo escribe el chart (o la política del tipo). */
  readonly range: TimeRange
  /** Velas que la vista pinta: toda la serie o cortada por el cursor de sesión. */
  readonly candles: readonly Candle[]
  /** Líneas calculadas en la serie completa y recortadas a `candles`. */
  readonly lines: readonly ChartLine[]
  readonly busy: boolean
  readonly status: Status
  /** Suscripción estilo useSyncExternalStore (el chart reacciona a cambios). */
  subscribe(listener: () => void): () => void
  /** Instantánea inmutable del estado; su identidad solo cambia al haber cambios. */
  getSnapshot(): ChartWindow
  /** El chart modifica la ventana con su rango visible. */
  setVisibleRange(range: TimeRange): void
  /** Recarga manual (reintentar): relee el repositorio y rellena los huecos. */
  reload(): Promise<void>
}

interface WindowState {
  range: TimeRange
  candles: readonly Candle[]
  lines: readonly ChartLine[]
  busy: boolean
  status: Status
}

/** Peticiones en vuelo compartidas: dos ventanas no piden el mismo trozo a la vez. */
const inFlight = new Map<string, Promise<number>>()

class WindowStore implements ChartWindow {
  readonly kind: WindowKind
  private readonly listeners = new Set<() => void>()
  private source: MarketDataSource
  private cursor: number | null
  private state: WindowState
  private snapshot: ChartWindow
  /** Indicadores de la serie completa: se recortan a la ventana (memoria SMA/EMA/RSI). */
  private indicators: readonly ChartLine[]
  /** Cambia al cambiar de par: invalida las auto-cargas en vuelo del par anterior. */
  private generation = 0

  constructor(
    kind: WindowKind,
    source: MarketDataSource,
    cursor: number | null,
    initialRange: TimeRange = {},
  ) {
    this.kind = kind
    this.source = source
    this.cursor = cursor
    this.indicators = buildLines(source.candles, source.settings)
    const candles = exposedCandles(source.candles, cursor)
    this.state = {
      range: initialRange,
      candles,
      lines: cropLines(this.indicators, candles),
      busy: false,
      status: null,
    }
    this.snapshot = this.buildSnapshot()
    // R1: un rango sembrado pide sus datos ya; si no, el chart lo emite
    // equivalente y `setVisibleRange` lo descarta por eco sin llegar a
    // `ensureData`.
    void this.ensureData(initialRange)
  }

  get range(): TimeRange {
    return this.state.range
  }
  get candles(): readonly Candle[] {
    return this.state.candles
  }
  get lines(): readonly ChartLine[] {
    return this.state.lines
  }
  get busy(): boolean {
    return this.state.busy
  }
  get status(): Status {
    return this.state.status
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): ChartWindow => this.snapshot

  setVisibleRange = (range: TimeRange): void => {
    // Eco de `setData`: un rango equivalente al expuesto no cambia nada ni recarga.
    if (equivalentRanges(range, this.state.range)) return
    this.apply({ range })
    void this.ensureData(range)
  }

  reload = async (): Promise<void> => {
    this.source.reload()
    this.apply({ status: null })
    await this.ensureData(this.state.range)
  }

  /** Adopta la fuente global (par, velas, indicadores) y el cursor de sesión. */
  sync(source: MarketDataSource, cursor: number | null): void {
    const pairChanged =
      source.instrument !== this.source.instrument || source.timeframe !== this.source.timeframe
    const candlesChanged = source.candles !== this.source.candles
    const settingsChanged = source.settings !== this.source.settings
    const cursorChanged = cursor !== this.cursor
    this.source = source
    this.cursor = cursor
    if (!pairChanged && !candlesChanged && !settingsChanged && !cursorChanged) return

    if (pairChanged || candlesChanged || settingsChanged) {
      this.indicators = buildLines(source.candles, source.settings)
    }

    const candles = exposedCandles(source.candles, cursor)
    const patch: Partial<WindowState> = { candles, lines: cropLines(this.indicators, candles) }
    if (pairChanged) {
      // Rango y mensajes del par anterior dejan de significar nada.
      this.generation += 1
      patch.range = {}
      patch.busy = false
      patch.status = null
    }
    this.apply(patch)
  }

  /**
   * Rellena los huecos del rango deseado (lo disponible en la fuente → proveedor),
   * con techo (`planWindowRequests`) y recorte anti-futuro al cursor (§7B/§2.3).
   */
  private async ensureData(range: TimeRange): Promise<void> {
    const source = this.source
    const wanted = freshRange(range, source.candles, this.cursor)
    if (wanted === null) return

    const requests = planWindowRequests(wanted, source.candles, source.timeframe)
    if (requests.length === 0) return

    const generation = this.generation
    this.apply({ busy: true, status: null })

    let loaded = 0
    try {
      for (const request of requests) {
        loaded += await this.load(source, request)
      }
      if (generation !== this.generation) return
      const status: Status = {
        kind: 'success',
        text: `${loaded} velas cargadas de ${source.instrument} (${source.timeframe})`,
      }
      source.reload()
      this.apply({ busy: false, status })
      source.onStatus(status)
    } catch (error) {
      if (generation !== this.generation) return
      const status: Status = { kind: 'error', text: describeError(error) }
      this.apply({ busy: false, status })
      source.onStatus(status)
    }
  }

  /** Descarga un trozo y lo guarda; misma clave → misma promesa compartida. */
  private load(source: MarketDataSource, range: TimeRange): Promise<number> {
    const key = `${source.instrument}|${source.timeframe}|${range.from}|${range.to}`
    const pending = inFlight.get(key)
    if (pending !== undefined) return pending

    const task = source.provider
      .getCandles(source.instrument, source.timeframe, range)
      .then((fetched) => {
        source.repository.save(source.instrument, source.timeframe, fetched)
        return fetched.length
      })
      .finally(() => {
        inFlight.delete(key)
      })
    inFlight.set(key, task)
    return task
  }

  private apply(patch: Partial<WindowState>): void {
    this.state = { ...this.state, ...patch }
    this.snapshot = this.buildSnapshot()
    this.listeners.forEach((listener) => listener())
  }

  private buildSnapshot(): ChartWindow {
    return {
      kind: this.kind,
      range: this.state.range,
      candles: this.state.candles,
      lines: this.state.lines,
      busy: this.state.busy,
      status: this.state.status,
      subscribe: this.subscribe,
      getSnapshot: this.getSnapshot,
      setVisibleRange: this.setVisibleRange,
      reload: this.reload,
    }
  }
}

export function useChartWindow(
  kind: WindowKind,
  source: MarketDataSource,
  cursor: number | null,
  initial?: StoredChartUi | null,
): ChartWindow {
  const [store] = useState(
    () => new WindowStore(kind, source, cursor, initialRangeFor(kind, source, initial)),
  )
  useEffect(() => {
    store.sync(source, cursor)
  })
  return store
}

/**
 * Rango persistido de esta ventana si el par coincide (D6): un rango de otro
 * activo no describe nada aquí y `sync` lo borraría al detectar el cambio.
 */
function initialRangeFor(
  kind: WindowKind,
  source: MarketDataSource,
  initial?: StoredChartUi | null,
): TimeRange {
  if (initial === null || initial === undefined) return {}
  if (initial.rangePair !== `${source.instrument}:${source.timeframe}`) return {}
  return initial.ranges?.[kind] ?? {}
}

/** Velas que la vista puede pintar: toda la serie o lo consumido por la sesión. */
function exposedCandles(candles: readonly Candle[], cursor: number | null): readonly Candle[] {
  return cursor === null ? candles : candles.slice(0, Math.max(0, cursor))
}

/** Recorte anti-futuro del rango a rellenar; sin rango decidido → nada que rellenar. */
function freshRange(
  range: TimeRange,
  candles: readonly Candle[],
  cursor: number | null,
): TimeRange | null {
  if (range.from === undefined || range.to === undefined) return null
  if (cursor === null) return range
  if (cursor <= 0) return null
  const limit = candles[cursor - 1]?.time
  if (limit === undefined) return null
  const to = Math.min(range.to, limit)
  return to < range.from ? null : { from: range.from, to }
}

/** Los indicadores se calculan en la serie completa y se recortan a la ventana. */
function cropLines(lines: readonly ChartLine[], candles: readonly Candle[]): ChartLine[] {
  const last = candles[candles.length - 1]
  if (last === undefined) return lines.map((line) => ({ ...line, values: [] }))
  return lines.map((line) => ({
    ...line,
    values: line.values.filter((value) => value.time <= last.time),
  }))
}
