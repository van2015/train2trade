import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import {
  type FetchOutcome,
  describeFetchError,
  fetchMissing,
} from '@/components/hooks/fetchMissing'
import { useLiveFeed } from '@/components/hooks/useLiveFeed'
import { usePriceAlerts } from '@/components/hooks/usePriceAlerts'
import { notifyPriceAlert } from '@/components/utils/priceNotification'
import {
  DEFAULT_INDICATOR_SETTINGS,
  type IndicatorSettings,
} from '@/components/utils/indicatorLines'
import {
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import {
  DEFAULT_BOX_STYLE,
  syncBoxSequence,
  type BoxStyle,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import type { DrawingTool } from '@/components/utils/drawingTool'
import type { DrawingsState } from '@/components/utils/drawings'
import { syncProfileSequence } from '@/components/utils/profileDrawing'
import type { PairChartUi, SessionChartUi } from '@/components/utils/chartUiStorage'
import { describeError } from '@/domain/errors'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import type { PriceAlert } from '@/domain/alerts/priceAlert'
import type { CandleRepository } from '@/storage/candleRepository'
import type { InstrumentCatalogRepository } from '@/storage/instrumentCatalogRepository'

/** Caducidad del catálogo de activos (plan `multi-provider-plan.md`, D4). */
export const CATALOG_TTL_MS = 24 * 60 * 60 * 1000

/** true si el catálogo guardado en `fetchedAt` sigue siendo utilizable. */
export function isCatalogFresh(fetchedAt: number, now: number): boolean {
  return now - fetchedAt < CATALOG_TTL_MS
}

/** Mensaje de la última operación de datos (éxito o error). */
export type Status = { kind: 'success' | 'error'; text: string } | null

/**
 * Rebanada que consumen las ventanas (`useWindows`): instrumento/timeframe,
 * settings y el pipeline de datos. El sidebar sigue escribiendo en `useMarketData`.
 */
export interface MarketDataSource {
  instrument: Instrument
  timeframe: Timeframe
  /** Velas globales del par activo (lo que hay en el repositorio). */
  candles: readonly Candle[]
  /** Indicadores: la ventana los calcula sobre la serie completa. */
  settings: IndicatorSettings
  repository: CandleRepository
  provider: MarketDataProvider
  /** Vuelve a leer el repositorio → nueva serie global (las ventanas la adoptan). */
  reload(): void
  /** Mensaje de una operación de datos (manual o auto-carga de una ventana). */
  onStatus(status: Status): void
}

/** Serie leída del repositorio con el proveedor y el par al que pertenece. */
interface StoredSeries {
  repository: CandleRepository
  instrument: Instrument
  timeframe: Timeframe
  candles: readonly Candle[]
  error: string | null
}

/** Rebanada de datos de mercado que comparten el sidebar y el área principal. */
export interface MarketDataSlice {
  instrument: Instrument
  timeframe: Timeframe
  /** Velas locales del instrumento/timeframe activos (no la serie completa). */
  candles: readonly Candle[]
  instruments: readonly Instrument[]
  /** Activos del catálogo del proveedor activo (sin los almacenados: van aparte). */
  catalog: readonly Instrument[]
  /** Indicadores del gráfico: los ajusta el sidebar, los dibuja el chart. */
  settings: IndicatorSettings
  /** Dibujos sobre el chart (perfiles, cajas, herramienta y selección). */
  drawings: DrawingsState
  /** Alertas de precio del par activo (plan `price-alerts-plan.md`, D7). */
  alerts: readonly PriceAlert[]
  busy: boolean
  status: Status
  /** Lo que necesitan las ventanas para exponer datos y rellenar huecos. */
  source: MarketDataSource
  onInstrumentChange: (instrument: Instrument) => void
  onTimeframeChange: (timeframe: Timeframe) => void
  onSettingsChange: (settings: IndicatorSettings) => void
  /** Añade una alerta en el precio dado (clic derecho en el chart, D6). */
  onAlertAdd: (price: number) => void
  onAlertRemove: (id: string) => void
  onAlertRearm: (id: string) => void
  /**
   * Hidrata el contenido del par tras cambiar de par/proveedor (plan
   * `pair-chart-state-plan.md`, D4/D5): sustituye indicadores y cajas por los
   * de la entrada destino —`null` ⇒ defaults— y re-adelanta el contador de
   * cajas. Los perfiles y el estilo no se tocan (globales, D2).
   */
  onPairChange: (state: PairChartUi | null) => void
  onFetch: (range: TimeRange | undefined) => Promise<void>
  onImport: (candles: readonly Candle[]) => Promise<void>
  /** Error de un panel (p. ej. el importador CSV) → mensaje en el sidebar. */
  onError: (message: string) => void
}

export interface UseMarketDataOptions {
  repository: CandleRepository
  provider: MarketDataProvider
  /**
   * Catálogo de activos persistido (plan `multi-provider-plan.md`): se lee
   * primero y solo se refresca si falta o caducó (TTL `CATALOG_TTL_MS`).
   */
  catalogRepository?: InstrumentCatalogRepository
  /**
   * Almacén de las alertas de precio (plan `price-alerts-plan.md`, D3): clave
   * por `par:proveedor`. Ausente ⇒ alertas solo en memoria (tests).
   */
  alertStorage?: Storage | null
  /**
   * Feed en vivo de la vela en curso (plan `live-feed-plan.md`, D5): solo la
   * pestaña Gráfico activa y la página visible. Ausente ⇒ apagado.
   */
  liveEnabled?: boolean
  /**
   * Sesión persistida (plan `chart-persistence-plan.md` + `pair-chart-state-
   * plan.md`, D9): par/pestaña/perfiles/estilo del arranque. `null`/ausente ⇒
   * defaults.
   */
  initial?: SessionChartUi | null
  /**
   * Contenido persistido del par del arranque (indicadores/cajas/rangos, D9):
   * `null`/ausente ⇒ defaults. El contenido posterior lo hidrata `onPairChange`.
   */
  pairInitial?: PairChartUi | null
}

export function useMarketData({
  repository,
  provider,
  catalogRepository,
  alertStorage,
  liveEnabled = false,
  initial = null,
  pairInitial = null,
}: UseMarketDataOptions): MarketDataSlice {
  // Los ids restaurados adelantan los contadores (D8) antes del primer
  // `nextBoxId()`/`nextProfileId()`; una sola vez, aunque el render se repita.
  const seeded = useRef(false)
  if (!seeded.current) {
    seeded.current = true
    syncBoxSequence((pairInitial?.boxes ?? []).map((stored) => stored.id))
    syncProfileSequence((initial?.profiles ?? []).map((stored) => stored.id))
  }

  const [instrument, setInstrument] = useState<Instrument>(() => restoredInstrument(initial))
  const [timeframe, setTimeframe] = useState<Timeframe>(() => restoredTimeframe(initial))
  const [instruments, setInstruments] = useState<readonly Instrument[]>([])
  const [catalog, setCatalog] = useState<readonly Instrument[]>([])
  const [settings, setSettings] = useState<IndicatorSettings>(
    () => pairInitial?.indicators ?? DEFAULT_INDICATOR_SETTINGS,
  )
  const [profiles, setProfiles] = useState<readonly VolumeProfileSpec[]>(
    () => initial?.profiles ?? [],
  )
  const [profileSettings, setProfileSettings] = useState<VolumeProfileSettings>(
    () => initial?.profileSettings ?? DEFAULT_VOLUME_PROFILE_SETTINGS,
  )
  const [tool, setTool] = useState<DrawingTool | null>(null)
  const [boxes, setBoxes] = useState<readonly ChartBox[]>(() => pairInitial?.boxes ?? [])
  const [boxStyle, setBoxStyle] = useState<BoxStyle>(() => initial?.boxStyle ?? DEFAULT_BOX_STYLE)
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const [busy, setBusy] = useState(false)
  /** Cambia en cada `reload()` (guardar/importar): fuerza releer el repositorio. */
  const [version, setVersion] = useState(0)
  /** Última serie leída, con el proveedor y el par al que pertenece. */
  const [stored, setStored] = useState<StoredSeries>(() => ({
    repository,
    instrument,
    timeframe,
    candles: [],
    error: null,
  }))

  /**
   * Lectura asíncrona del par activo (los proveedores son async): proveedor y
   * par viajan con la serie y **durante el render** se expone `[]` si aún no
   * corresponde — nunca la serie de otro par o proveedor (mismo invariante que
   * antes: timeframe y serie cambian juntos; un render mezclado dispara
   * auto-fetch de huecos fantasma).
   */
  useEffect(() => {
    let alive = true
    repository.find(instrument, timeframe).then(
      (found) => {
        if (alive) setStored({ repository, instrument, timeframe, candles: found, error: null })
      },
      (error: unknown) => {
        if (alive) {
          setStored({
            repository,
            instrument,
            timeframe,
            candles: [],
            error: describeError(error),
          })
        }
      },
    )
    return () => {
      alive = false
    }
  }, [repository, instrument, timeframe, version])

  useEffect(() => {
    if (stored.error !== null) setStatus({ kind: 'error', text: stored.error })
  }, [stored])

  /** El listado de instrumentos se relée con el mismo disparador que las velas. */
  useEffect(() => {
    let alive = true
    repository.listInstruments().then(
      (list) => {
        if (alive) setInstruments(list)
      },
      () => {
        // Sin listado no se rompe nada: las sugerencias quedan como estaban.
      },
    )
    return () => {
      alive = false
    }
  }, [repository, version])

  /**
   * Catálogo del proveedor — leer primero, caducar, refrescar (plan
   * `multi-provider-plan.md` §3.2): lo persistido se sirve al instante; si no
   * existe se pide a la API, y si está caducado se sirve igual (stale) y se
   * refresca en segundo plano. Un fallo de red o del repo conserva lo servido
   * (D11: degradar en silencio). El disparador es el **id** del proveedor, no
   * el objeto: en tests el provider es un literal nuevo en cada render.
   */
  useEffect(() => {
    if (catalogRepository === undefined) return
    let alive = true
    const providerId = provider.id
    // Nunca se expone el catálogo de otro proveedor (mismo invariante que la
    // serie): al cambiar de proveedor empieza vacío hasta que cargue el suyo.
    setCatalog([])

    const serve = (stored: readonly string[]) => {
      const parsed: Instrument[] = []
      for (const symbol of stored) {
        try {
          parsed.push(Instrument.from(symbol))
        } catch {
          // Símbolo guardado no representable: se descarta del catálogo.
        }
      }
      if (alive) setCatalog(parsed)
    }

    const refresh = () => {
      provider.listInstruments().then(
        (fetched) => {
          if (!alive) return
          setCatalog(fetched)
          // El guardado es best effort: una cuota llena no rompe el catálogo
          // servido (se volverá a pedir en la próxima caducidad).
          void catalogRepository.save(providerId, fetched, Date.now()).catch(() => undefined)
        },
        () => {
          // D11: exchange caído — se conserva lo servido (o []) sin romper la UI.
        },
      )
    }

    catalogRepository.get(providerId).then(
      (stored) => {
        if (!alive) return
        if (stored === null) {
          refresh()
          return
        }
        serve(stored.instruments)
        if (!isCatalogFresh(stored.fetchedAt, Date.now())) refresh()
      },
      () => {
        // Repo ilegible/corrupto: se intenta el fetch; si falla, D11.
        refresh()
      },
    )
    return () => {
      alive = false
    }
    // El disparador es el **id** del proveedor, no el objeto: en tests el
    // provider es un literal nuevo en cada render (re-ejecutaría el efecto
    // en bucle); el objeto se lee del closure de este render.
  }, [provider.id, catalogRepository])

  const candles =
    stored.repository === repository &&
    stored.instrument === instrument &&
    stored.timeframe === timeframe
      ? stored.candles
      : []

  const reload = useCallback(() => {
    setVersion((current) => current + 1)
  }, [])

  // Alertas de precio (plan `price-alerts-plan.md`, D7): se evalúan con cada
  // precio nuevo de la serie (tick, descarga o import) y se persisten por
  // `par:proveedor`. La notificación destruida en silencio (D5).
  const priceAlerts = usePriceAlerts({
    storage: alertStorage,
    instrument,
    providerId: provider.id,
    candles,
    onTriggered: (alert) => notifyPriceAlert(alert, instrument),
  })

  // Feed en vivo (D4/D5): el tick entra por el mismo camino que una descarga
  // — save + reload — con el coalescer del hook (D10). **Con alertas activas
  // el feed corre aunque la pestaña esté oculta** (plan
  // `alerts-background-plan.md`, D1) y `onTick` lleva cada mensaje al
  // evaluador de alertas **antes del coalescer** (D2): los eventos de red no
  // se throttlean en2º plano, los timers sí.
  useLiveFeed({
    enabled: liveEnabled || priceAlerts.alerts.some((alert) => alert.status === 'active'),
    provider,
    instrument,
    timeframe,
    repository,
    reload,
    onError: (error) => setStatus({ kind: 'error', text: describeError(error) }),
    onTick: (candle) => priceAlerts.onPrice(candle.close),
  })

  const onFetch = async (range: TimeRange | undefined) => {
    setBusy(true)
    setStatus(null)
    // D1: mismos huecos que la ventana (repositorio → huecos → páginas), sin
    // techo de recuento. Sin fechas ⇒ las últimas `pageSize` velas del
    // proveedor (D5 revisado: una sola página; la ventana completa el resto
    // al acercarse).
    const outcome = await fetchMissing(
      { instrument, timeframe, repository, provider },
      range ?? recentRange(timeframe, provider.pageSize),
    )
    reload() // D10: lo guardado se ve también si la pasada se cortó a mitad
    setStatus(fetchStatus(outcome, instrument, timeframe))
    setBusy(false)
  }

  const onImport = async (imported: readonly Candle[]): Promise<void> => {
    try {
      await repository.save(instrument, timeframe, imported)
      reload()
      setStatus({
        kind: 'success',
        text: `${imported.length} velas importadas en ${instrument} (${timeframe})`,
      })
    } catch (error) {
      setStatus({ kind: 'error', text: describeError(error) })
    }
  }

  const onError = (message: string) => setStatus({ kind: 'error', text: message })

  const source = useMemo<MarketDataSource>(
    () => ({
      instrument,
      timeframe,
      candles,
      settings,
      repository,
      provider,
      reload,
      onStatus: setStatus,
    }),
    [instrument, timeframe, candles, settings, repository, provider, reload],
  )

  /**
   * Arma/desarma la herramienta (D6): solo puede haber una activa y **armar
   * deselecciona** — el modo armado tiene prioridad sobre la selección.
   */
  const onToolChange = (next: DrawingTool | null) => {
    setTool(next)
    if (next === null) return
    setSelectedBoxId(null)
    setSelectedProfileId(null)
  }

  /** Si la lista nueva ya no contiene la caja seleccionada, queda deseleccionada. */
  const onBoxesChange = (next: ChartBox[]) => {
    setBoxes(next)
    setSelectedBoxId((current) =>
      current !== null && !next.some((box) => box.id === current) ? null : current,
    )
  }

  /** Ídem para los perfiles: si el seleccionado ya no existe, se deselecciona. */
  const onProfilesChange = (next: VolumeProfileSpec[]) => {
    setProfiles(next)
    setSelectedProfileId((current) =>
      current !== null && !next.some((profile) => profile.id === current) ? null : current,
    )
  }

  /** Solo un dibujo seleccionado a la vez: elegir una caja deselecciona el perfil. */
  const onSelectedBoxChange = (id: string | null) => {
    setSelectedBoxId(id)
    if (id !== null) setSelectedProfileId(null)
  }

  /** Ídem inverso (D1): el clic en el gráfico selecciona el perfil. */
  const onSelectedProfileChange = (id: string | null) => {
    setSelectedProfileId(id)
    if (id !== null) setSelectedBoxId(null)
  }

  const drawings: DrawingsState = {
    profiles,
    profileSettings,
    tool,
    boxes,
    boxStyle,
    selectedBoxId,
    selectedProfileId,
    onProfilesChange,
    onProfileSettingsChange: setProfileSettings,
    onToolChange,
    onBoxesChange,
    onBoxStyleChange: setBoxStyle,
    onSelectedBoxChange,
    onSelectedProfileChange,
  }

  /**
   * Hidratación al cambiar de par/proveedor (D4/D5): el contenido nuevo
   * sustituye al anterior en el mismo render de cambio — indicadores y cajas
   * vienen de la entrada destino (`null` ⇒ defaults) — y el contador de cajas
   * se re-adelanta a las ids restauradas. Perfiles y estilo no se tocan (D2).
   */
  const onPairChange = (state: PairChartUi | null): void => {
    const nextBoxes = state?.boxes ?? []
    setSettings(state?.indicators ?? DEFAULT_INDICATOR_SETTINGS)
    setBoxes(nextBoxes)
    // La selección apunta a una caja del par anterior: se descarta si ya no existe.
    setSelectedBoxId((current) =>
      current !== null && !nextBoxes.some((box) => box.id === current) ? null : current,
    )
    syncBoxSequence(nextBoxes.map((box) => box.id))
  }

  return {
    instrument,
    timeframe,
    candles,
    instruments,
    catalog,
    settings,
    drawings,
    busy,
    status,
    source,
    onInstrumentChange: setInstrument,
    onTimeframeChange: setTimeframe,
    onSettingsChange: setSettings,
    onPairChange,
    alerts: priceAlerts.alerts,
    onAlertAdd: priceAlerts.addAlert,
    onAlertRemove: priceAlerts.removeAlert,
    onAlertRearm: priceAlerts.rearmAlert,
    onFetch,
    onImport,
    onError,
  }
}

/** D5: rango «últimas velas» anclado al presente, con el ancho de una página. */
function recentRange(timeframe: Timeframe, pageSize: number): TimeRange {
  const to = Date.now()
  return { from: to - (pageSize - 1) * timeframe.ms, to }
}

/** Status del botón manual: fallo (con la cuota legible), nada que bajar o descarga hecha. */
function fetchStatus(outcome: FetchOutcome, instrument: Instrument, timeframe: Timeframe): Status {
  if (outcome.error !== undefined) {
    return { kind: 'error', text: describeFetchError(outcome.error, outcome.loaded) }
  }
  if (outcome.planned === 0) {
    return { kind: 'success', text: 'No hay datos que descargar en el rango (todo cubierto)' }
  }
  return {
    kind: 'success',
    text: `${outcome.loaded} velas descargadas de ${instrument} (${timeframe})`,
  }
}

/** Par del arranque; un valor ajeno en el estado persistido cae al default. */
function restoredInstrument(initial: SessionChartUi | null): Instrument {
  try {
    return Instrument.from(initial?.instrument ?? '')
  } catch {
    return Instrument.of('BTC', 'USDT')
  }
}

/** Ídem para el timeframe (`Timeframe.from` lanza en un código desconocido). */
function restoredTimeframe(initial: SessionChartUi | null): Timeframe {
  try {
    return Timeframe.from(initial?.timeframe ?? '')
  } catch {
    return Timeframe.HOUR
  }
}
