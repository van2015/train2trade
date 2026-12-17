import { useEffect, useRef } from 'react'
import type { MarketDataProvider } from '@/api/marketDataProvider'
import { Candle } from '@/domain/candles/candle'
import type { Timeframe } from '@/domain/candles/timeframe'
import type { Instrument } from '@/domain/instruments/instrument'
import type { CandleRepository } from '@/storage/candleRepository'

/** Ventana del coalescer (D10): máximo un `save + reload` por segundo. */
const COALESCE_MS = 1000

export interface LiveFeedOptions {
  /** Solo la pestaña Gráfico activa y la página visible (D5). */
  enabled: boolean
  provider: MarketDataProvider
  instrument: Instrument
  timeframe: Timeframe
  repository: Pick<CandleRepository, 'save'>
  /** Relee el repositorio tras guardar (mismo `reload` que el resto del pipeline). */
  reload: () => void
  /** Fallos del stream o del guardado → status de error (D11). */
  onError: (error: unknown) => void
}

/**
 * Feed en vivo de la vela en curso (plan `live-feed-plan.md`, D4/D5/D10):
 * suscribe `provider.streamCandles` —si existe— al par/timeframe y encamina
 * cada tick por el camino uniforme `repository.save` + `reload`, **coalescidos
 * a ≤ 1 por segundo** (D10): los mensajes que llegan mientras no se guardó se
 * acumulan en el último (`pending`), que es el que se guarda. Sin
 * `streamCandles` o con `enabled` apagado, no hace nada (silencio, D6).
 *
 * La limpieza cancela la suscripción, descarta el pendiente y limpia el
 * temporizador. `onError` vive en un ref: sus llamadores lo pasan como lambda
 * de render y su identidad re-suscribiría el socket en cada repintado.
 */
export function useLiveFeed({
  enabled,
  provider,
  instrument,
  timeframe,
  repository,
  reload,
  onError,
}: LiveFeedOptions): void {
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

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
        pending = candle
        timer ??= setTimeout(flush, COALESCE_MS)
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
