import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { DEFAULT_INDICATOR_SETTINGS, type IndicatorSettings } from '@/components/utils/chartData'
import {
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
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
  onFetch: (range: TimeRange | undefined) => Promise<void>
  onImport: (candles: readonly Candle[]) => void
  /** Error de un panel (p. ej. el importador CSV) → mensaje en el sidebar. */
  onError: (message: string) => void
}

export interface UseMarketDataOptions {
  repository: CandleRepository
  provider: MarketDataProvider
}

export function useMarketData({ repository, provider }: UseMarketDataOptions): MarketDataSlice {
  const [instrument, setInstrument] = useState<Instrument>(() => Instrument.of('BTC', 'USDT'))
  const [timeframe, setTimeframe] = useState<Timeframe>(Timeframe.HOUR)
  const [instruments, setInstruments] = useState<readonly Instrument[]>(() =>
    repository.listInstruments(),
  )
  const [settings, setSettings] = useState<IndicatorSettings>(DEFAULT_INDICATOR_SETTINGS)
  const [profiles, setProfiles] = useState<readonly VolumeProfileSpec[]>([])
  const [profileSettings, setProfileSettings] = useState<VolumeProfileSettings>(
    DEFAULT_VOLUME_PROFILE_SETTINGS,
  )
  const [drawing, setDrawing] = useState(false)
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

  return {
    instrument,
    timeframe,
    candles,
    instruments,
    settings,
    profiles,
    profileSettings,
    drawing,
    busy,
    status,
    source,
    onInstrumentChange: setInstrument,
    onTimeframeChange: setTimeframe,
    onSettingsChange: setSettings,
    onProfilesChange: setProfiles,
    onProfileSettingsChange: setProfileSettings,
    onDrawingChange: setDrawing,
    onFetch,
    onImport,
    onError,
  }
}
