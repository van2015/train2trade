import { useEffect, useState } from 'react'
import type { TimeRange } from '@/api/marketDataProvider'
import { clampRangeWidth, clampToRecentWindow } from '@/api/windowFetch'
import { type MarketDataSource, type Status } from '@/components/hooks/useMarketData'
import { type ChartLine, buildLines } from '@/components/utils/indicatorLines'
import { describeFetchError, fetchMissing } from '@/components/hooks/fetchMissing'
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
  /**
   * Re-descarga **forzada** del rango visible: pide el rango entero aunque esté
   * cubierto (plan `force-refetch-plan.md`, D1/D2) para remediar datos
   * presentes pero incompletos. No borra nada: el upsert renueva.
   */
  refresh(): Promise<void>
}

interface WindowState {
  range: TimeRange
  candles: readonly Candle[]
  lines: readonly ChartLine[]
  busy: boolean
  status: Status
}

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
  /** Solo la activa rellena; las ocultas piden al abrir su pestaña. */
  private active: boolean

  constructor(
    kind: WindowKind,
    source: MarketDataSource,
    cursor: number | null,
    initialRange: TimeRange = {},
    active = true,
  ) {
    this.kind = kind
    this.source = source
    this.cursor = cursor
    this.active = active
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
    // `ensureData`. Solo si la ventana es la activa: una oculta no rellena
    // hasta que se abre (evita duplicar huecos con la activa en el arranque).
    if (active) void this.ensureData(initialRange)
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
    const clamped = clampRangeWidth(range, this.source.timeframe)
    // Eco de `setData`: un rango equivalente al expuesto no cambia nada ni
    // recarga. Si hubo que acotar (D2), en cambio, se guarda aunque sus valores
    // coincidan con los expuestos: el chart está mostrando el ancho y hay que
    // devolverle el acotado — el objecto nuevo dispara el effect que lo aplica.
    if (equivalentRanges(clamped, range) && equivalentRanges(range, this.state.range)) return
    this.apply({ range: clamped })
    void this.ensureData(clamped)
  }

  reload = async (): Promise<void> => {
    this.source.reload()
    this.apply({ status: null })
    await this.ensureData(this.state.range)
  }

  /**
   * Re-descarga forzada del rango visible (plan `force-refetch-plan.md`, D1):
   * pide `state.range` entero ignorando la cobertura. Mantiene el ancho de
   * ventana (D1) y el recorte anti-futuro al cursor (D3), pero **no** el de
   * «última página» (D4): aquí se pide el rango visible completo.
   */
  refresh = async (): Promise<void> => {
    await this.ensureData(this.state.range, { force: true })
  }

  /**
   * Adopta la fuente global (par, velas, indicadores), el cursor de sesión y
   * el estado activo. Al pasar a activa (cambio de pestaña) rellena lo que
   * falte de su rango: las ocultas no autofillan, solo lo que se abre.
   */
  sync(source: MarketDataSource, cursor: number | null, active = true): void {
    const becameActive = active && !this.active
    this.active = active
    const pairChanged =
      source.instrument !== this.source.instrument || source.timeframe !== this.source.timeframe
    const candlesChanged = source.candles !== this.source.candles
    const settingsChanged = source.settings !== this.source.settings
    const cursorChanged = cursor !== this.cursor
    this.source = source
    this.cursor = cursor

    if (pairChanged || candlesChanged || settingsChanged || cursorChanged) {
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

    if (becameActive) void this.ensureData(this.state.range)
  }

  /**
   * Rellena los huecos del rango deseado con `fetchMissing` (huecos = rango −
   * repositorio; sin techo de recuento). El ancho lo acota el viewport (D2, ya
   * hecho al entrar) y el recorte anti-futuro sigue mandando sobre él (§7B/§2.3).
   *
   * Con `options.force` se pide el rango **entero** aunque esté cubierto (plan
   * `force-refetch-plan.md`, D2) y se omite el recorte a la última página (D4),
   * que es una optimización del auto-fetch hacia el presente.
   */
  private async ensureData(range: TimeRange, options: { force?: boolean } = {}): Promise<void> {
    const source = this.source
    const wanted = freshRange(clampRangeWidth(range, source.timeframe), source.candles, this.cursor)
    if (wanted === null) return
    // Reporte (2026-12-18): con el rango llegando al presente solo se pide la
    // última página (plan `anchored-window-fetch-plan.md`, D1) — no se puentea
    // desde la última vela hasta hoy. El rango histórico queda intacto (D3).
    const fetchable =
      options.force === true
        ? wanted
        : clampToRecentWindow(wanted, source.timeframe, source.provider.pageSize)

    const generation = this.generation
    const outcome = await fetchMissing(source, fetchable, {
      force: options.force,
      onPlanned: (planned) => {
        // Sin peticiones no hay nada que cargar: `busy` ni se enciende (ni se notifica).
        if (planned > 0) this.apply({ busy: true, status: null })
      },
    })
    // Cambio de par en vuelo: el resultado de esta pasada ya no significa nada.
    if (generation !== this.generation) return

    // D10: lo guardado se ve también si la pasada se cortó a mitad.
    if (outcome.planned > 0) source.reload()

    if (outcome.error === undefined && outcome.planned === 0) return // nada que notificar

    const verb = options.force === true ? 're-descargadas' : 'cargadas'
    const status: Status =
      outcome.error === undefined
        ? {
            kind: 'success',
            text: `${outcome.loaded} velas ${verb} de ${source.instrument} (${source.timeframe})`,
          }
        : { kind: 'error', text: describeFetchError(outcome.error, outcome.loaded) }
    this.apply(outcome.planned > 0 ? { busy: false, status } : { status })
    source.onStatus(status)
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
      refresh: this.refresh,
    }
  }
}

export function useChartWindow(
  kind: WindowKind,
  source: MarketDataSource,
  cursor: number | null,
  /** Rango persistido del par activo (plan `pair-chart-state-plan.md`, D7/D9). */
  initialRange: TimeRange = {},
  active = true,
): ChartWindow {
  const [store] = useState(() => new WindowStore(kind, source, cursor, initialRange, active))
  useEffect(() => {
    store.sync(source, cursor, active)
  })
  return store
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
