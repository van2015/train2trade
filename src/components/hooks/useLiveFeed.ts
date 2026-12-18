import { useEffect, useRef } from 'react'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import type { Instrument } from '@/domain/instruments/instrument'
import type { CandleRepository } from '@/storage/candleRepository'

/** Ventana del coalescer a la vista (D10): máximo un `save + reload` por segundo. */
const COALESCE_MS = 1000
/**
 * Ventana con la página oculta (plan `alerts-background-plan.md`, D4): los
 * timers se throttlean en2º plano y el gráfico está detenido — se escribe ~10×
 * menos; las alertas **no** dependen de este timer (evalúan en `onTick`).
 */
const HIDDEN_COALESCE_MS = 10_000

export interface LiveFeedOptions {
  /** Solo la pestaña Gráfico activa y la página visible (D5), o alertas activas (D1). */
  enabled: boolean
  provider: MarketDataProvider
  instrument: Instrument
  timeframe: Timeframe
  repository: Pick<CandleRepository, 'save'>
  /** Relee el repositorio tras guardar (mismo `reload` que el resto del pipeline). */
  reload: () => void
  /** Fallos del stream o del guardado → status de error (D11). */
  onError: (error: unknown) => void
  /**
   * Mensaje crudo del stream **antes** del coalescer (plan
   * `alerts-background-plan.md`, D2): la evaluación de alertas vive aquí porque
   * los eventos de red no se throttlean en2º plano — el timer sí.
   */
  onTick?: (candle: Candle) => void
}

/**
 * Feed en vivo de la vela en curso (plan `live-feed-plan.md`, D4/D5/D10 +
 * `alerts-background-plan.md`, D1/D2/D4): suscribe `provider.streamCandles`
 * —si existe— al par/timeframe. Cada mensaje pasa por `onTick` (evaluación
 * inmediata de alertas) y el último se guarda por el camino uniforme
 * `repository.save` + `reload`, **coalescidos** a 1 s con la página visible y
 * 10 s con ella oculta (D4): los mensajes acumulados se reducen al último
 * (`pending`), que es el que se guarda. Sin `streamCandles` o con `enabled`
 * apagado, no hace nada (silencio, D6).
 *
 * La limpieza cancela la suscripción, descarta el pendiente y limpia el
 * temporizador. `onError` y `onTick` viven en refs: sus llamadores los pasan
 * como lambdas de render y su identidad re-suscribiría el socket en cada
 * repintado.
 */
export function useLiveFeed({
  enabled,
  provider,
  instrument,
  timeframe,
  repository,
  reload,
  onError,
  onTick,
}: LiveFeedOptions): void {
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const onTickRef = useRef(onTick)
  onTickRef.current = onTick

  useEffect(() => {
    if (!enabled || provider.streamCandles === undefined) return
    let alive = true
    let pending: Candle | null = null
    let timer: ReturnType<typeof setTimeout> | null = null

    const flush = (): void => {
      timer = null
      const candle = pending
      pending = null
      if (!alive || candle === null) return
      repository.save(instrument, timeframe, [candle]).then(
        () => {
          if (alive) reload()
        },
        (error: unknown) => {
          if (alive) onErrorRef.current(error)
        },
      )
    }

    const cancel = provider.streamCandles(
      instrument,
      timeframe,
      (candle) => {
        if (!alive) return
        // Evaluación en el mensaje (D2): los timers de este coalescer se
        // throttlean en2º plano, los eventos de red no.
        onTickRef.current?.(candle)
        pending = candle
        // El delay se calcula al agendar: oculto ⇒ ventana larga (D4).
        const delay = document.hidden ? HIDDEN_COALESCE_MS : COALESCE_MS
        timer ??= setTimeout(flush, delay)
      },
      (error) => {
        if (alive) onErrorRef.current(error)
      },
    )

    return () => {
      alive = false
      if (timer !== null) clearTimeout(timer)
      cancel()
    }
  }, [enabled, provider, instrument, timeframe, repository, reload])
}
