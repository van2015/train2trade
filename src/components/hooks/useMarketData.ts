import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { DEFAULT_INDICATOR_SETTINGS, type IndicatorSettings } from '@/components/utils/chartData'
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
import { syncProfileSequence } from '@/components/utils/profileDrawing'
import type { StoredChartUi } from '@/components/utils/chartUiStorage'
import { describeError } from '@/domain/errors'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import type { CandleRepository } from '@/storage/candleRepository'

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

/** Rebanada de datos de mercado que comparten el sidebar y el área principal. */
export interface MarketDataSlice {
  instrument: Instrument
  timeframe: Timeframe
  /** Velas locales del instrumento/timeframe activos (no la serie completa). */
  candles: readonly Candle[]
  instruments: readonly Instrument[]
  /** Indicadores del gráfico: los ajusta el sidebar, los dibuja el chart. */
  settings: IndicatorSettings
  /** Perfiles FRVP dibujados en la pestaña Gráfico (rangos temporales). */
  profiles: readonly VolumeProfileSpec[]
  /** Ajustes globales del FRVP (filas, modo, value area, estilo). */
  profileSettings: VolumeProfileSettings
  /** Modo "añadir rango" armado desde el panel. */
  drawing: boolean
  /** Cajas dibujadas sobre el chart (estilo TV; en memoria, pestaña Gráfico). */
  boxes: readonly ChartBox[]
  /** Estilo por defecto de las cajas nuevas (cada caja ya colocada lleva el suyo). */
  boxStyle: BoxStyle
  /** Modo "añadir caja" armado desde el panel. */
  boxTool: boolean
  /** Caja seleccionada: para mostrar su estilo y poder borrarla. */
  selectedBoxId: string | null
  /** Perfil seleccionado: para resaltarlo y poder borrarlo desde el gráfico. */
  selectedProfileId: string | null
  busy: boolean
  status: Status
  /** Lo que necesitan las ventanas para exponer datos y rellenar huecos. */
  source: MarketDataSource
  onInstrumentChange: (instrument: Instrument) => void
  onTimeframeChange: (timeframe: Timeframe) => void
  onSettingsChange: (settings: IndicatorSettings) => void
  onProfilesChange: (profiles: VolumeProfileSpec[]) => void
  onProfileSettingsChange: (settings: VolumeProfileSettings) => void
  onDrawingChange: (drawing: boolean) => void
  onBoxesChange: (boxes: ChartBox[]) => void
  onBoxStyleChange: (style: BoxStyle) => void
  onBoxToolChange: (armed: boolean) => void
  onSelectedBoxChange: (id: string | null) => void
  onSelectedProfileChange: (id: string | null) => void
  onFetch: (range: TimeRange | undefined) => Promise<void>
  onImport: (candles: readonly Candle[]) => void
  /** Error de un panel (p. ej. el importador CSV) → mensaje en el sidebar. */
  onError: (message: string) => void
}

export interface UseMarketDataOptions {
  repository: CandleRepository
  provider: MarketDataProvider
  /**
   * Estado persistido del gráfico (plan `chart-persistence-plan.md`): semilla
   * del arranque. `null`/ausente ⇒ defaults. Las herramientas de dibujo no
   * vienen aquí: son estado de sesión (D5).
   */
  initial?: StoredChartUi | null
}

export function useMarketData({
  repository,
  provider,
  initial = null,
}: UseMarketDataOptions): MarketDataSlice {
  // Los ids restaurados adelantan los contadores (D8) antes del primer
  // `nextBoxId()`/`nextProfileId()`; una sola vez, aunque el render se repita.
  const seeded = useRef(false)
  if (!seeded.current) {
    seeded.current = true
    syncBoxSequence((initial?.boxes ?? []).map((stored) => stored.id))
    syncProfileSequence((initial?.profiles ?? []).map((stored) => stored.id))
  }

  const [instrument, setInstrument] = useState<Instrument>(() => restoredInstrument(initial))
  const [timeframe, setTimeframe] = useState<Timeframe>(() => restoredTimeframe(initial))
  const [instruments, setInstruments] = useState<readonly Instrument[]>(() =>
    repository.listInstruments(),
  )
  const [settings, setSettings] = useState<IndicatorSettings>(
    () => initial?.indicators ?? DEFAULT_INDICATOR_SETTINGS,
  )
  const [profiles, setProfiles] = useState<readonly VolumeProfileSpec[]>(
    () => initial?.profiles ?? [],
  )
  const [profileSettings, setProfileSettings] = useState<VolumeProfileSettings>(
    () => initial?.profileSettings ?? DEFAULT_VOLUME_PROFILE_SETTINGS,
  )
  const [drawing, setDrawing] = useState(false)
  const [boxTool, setBoxTool] = useState(false)
  const [boxes, setBoxes] = useState<readonly ChartBox[]>(() => initial?.boxes ?? [])
  const [boxStyle, setBoxStyle] = useState<BoxStyle>(() => initial?.boxStyle ?? DEFAULT_BOX_STYLE)
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const [busy, setBusy] = useState(false)
  /** Cambia en cada `reload()` (guardar/importar): fuerza releer el repositorio. */
  const [version, setVersion] = useState(0)

  /**
   * Velas del par activo derivadas **durante el render**: instrumento,
   * timeframe y serie cambian juntos. Derivarlas en un `useEffect` dejaba un
   * render «mezclado» (timeframe nuevo con velas del anterior) y, como el chart
   * emite su rango en ese mismo flush, el auto-fetch trataba la separación
   * entre las velas viejas como huecos perdidos: lluvia de peticiones al bajar
   * de timeframe (1h → 1m/5m/15m), nunca al subirlo.
   */
  const read = useMemo(() => {
    try {
      return { candles: repository.find(instrument, timeframe), error: null as string | null }
    } catch (error) {
      return { candles: [] as readonly Candle[], error: describeError(error) }
    }
  }, [repository, instrument, timeframe, version])

  useEffect(() => {
    if (read.error !== null) setStatus({ kind: 'error', text: read.error })
  }, [read])

  const candles = read.candles

  const reload = useCallback(() => {
    setInstruments(repository.listInstruments())
    setVersion((current) => current + 1)
  }, [repository])

  const onFetch = async (range: TimeRange | undefined) => {
    setBusy(true)
    setStatus(null)
    try {
      const fetched = await provider.getCandles(instrument, timeframe, range)
      repository.save(instrument, timeframe, fetched)
      reload()
      setStatus({
        kind: 'success',
        text: `${fetched.length} velas descargadas de ${instrument} (${timeframe})`,
      })
    } catch (error) {
      setStatus({ kind: 'error', text: describeError(error) })
    } finally {
      setBusy(false)
    }
  }

  const onImport = (imported: readonly Candle[]) => {
    try {
      repository.save(instrument, timeframe, imported)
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
   * Armar un modo de dibujo desarma el otro y deselecciona: solo puede haber un
   * clic activo en el chart (el modo armado tiene prioridad sobre la selección).
   */
  const onDrawingChange = (armed: boolean) => {
    setDrawing(armed)
    if (!armed) return
    setBoxTool(false)
    setSelectedBoxId(null)
  }

  const onBoxToolChange = (armed: boolean) => {
    setBoxTool(armed)
    if (!armed) return
    setDrawing(false)
    setSelectedBoxId(null)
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

  return {
    instrument,
    timeframe,
    candles,
    instruments,
    settings,
    profiles,
    profileSettings,
    drawing,
    boxes,
    boxStyle,
    boxTool,
    selectedBoxId,
    selectedProfileId,
    busy,
    status,
    source,
    onInstrumentChange: setInstrument,
    onTimeframeChange: setTimeframe,
    onSettingsChange: setSettings,
    onProfilesChange,
    onProfileSettingsChange: setProfileSettings,
    onDrawingChange,
    onBoxesChange,
    onBoxStyleChange: setBoxStyle,
    onBoxToolChange,
    onSelectedBoxChange,
    onSelectedProfileChange,
    onFetch,
    onImport,
    onError,
  }
}

/** Par del arranque; un valor ajeno en el estado persistido cae al default. */
function restoredInstrument(initial: StoredChartUi | null): Instrument {
  try {
    return Instrument.from(initial?.instrument ?? '')
  } catch {
    return Instrument.of('BTC', 'USDT')
  }
}

/** Ídem para el timeframe (`Timeframe.from` lanza en un código desconocido). */
function restoredTimeframe(initial: StoredChartUi | null): Timeframe {
  try {
    return Timeframe.from(initial?.timeframe ?? '')
  } catch {
    return Timeframe.HOUR
  }
}
