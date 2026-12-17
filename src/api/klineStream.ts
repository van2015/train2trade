import { Candle } from '@/domain/candles/candle'
import { MarketDataError } from '@/api/marketDataProvider'
import type { WebSocketLike } from '@/api/webSocket'

/** Primer reintento tras un corte (D11: backoff exponencial 1 s → 30 s). */
const BASE_DELAY_MS = 1000
/** Tope del backoff de reconexión (D11). */
const MAX_DELAY_MS = 30_000

export interface KlineStreamOptions {
  /** Abre la conexión (se invoca también en cada reconexión). */
  connect: () => WebSocketLike
  /** Tras abrir: enviar el `subscribe` (Bybit/Bitget). Un fallo aquí reintenta. */
  onOpen?: (socket: WebSocketLike) => void
  /** Antes de cerrar en un cancelado: enviar el `unsubscribe` (Bybit/Bitget). */
  onCancel?: (socket: WebSocketLike) => void
  /** Mensaje → vela en curso; `null` = mensaje ajeno. Lanza `MarketDataError` = fallo fatal. */
  parse: (data: string) => Candle | null
  /** Cada vela recibida del stream. */
  onUpdate: (candle: Candle) => void
  /** Fallo fatal (suscripción rechazada): la suscripción queda cancelada. */
  onError: (error: MarketDataError) => void
}

/**
 * Suscripción kline con **reconexión silenciosa** (plan `live-feed-plan.md`,
 * D11): un corte de red reabre con backoff exponencial 1 s → 30 s (se reinicia
 * al recibir mensajes); solo un **fallo fatal** — `parse` lanzando
 * `MarketDataError`, p. ej. la suscripción rechazada por el exchange — corta
 * la suscripción y dispara `onError`. Devuelve la cancelación: envía
 * `onCancel` (unsubscribe), cierra y detiene cualquier reconexión en vuelo.
 */
export function openKlineStream(options: KlineStreamOptions): () => void {
  const { connect, onOpen, onCancel, parse, onUpdate, onError } = options

  let cancelled = false
  let socket: WebSocketLike | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let delay = BASE_DELAY_MS

  const detach = (current: WebSocketLike): void => {
    current.onopen = null
    current.onmessage = null
    current.onerror = null
    current.onclose = null
  }

  const teardown = (): void => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    if (socket !== null) {
      const current = socket
      socket = null
      detach(current)
      try {
        onCancel?.(current)
        current.close()
      } catch {
        // El socket ya estaba roto: no hay nada que cancelar ni cerrar.
      }
    }
  }

  const scheduleReconnect = (): void => {
    if (cancelled || retryTimer !== null) return
    const wait = delay
    delay = Math.min(delay * 2, MAX_DELAY_MS)
    retryTimer = setTimeout(() => {
      retryTimer = null
      open()
    }, wait)
  }

  const fatal = (error: MarketDataError): void => {
    if (cancelled) return
    cancelled = true
    teardown()
    onError(error)
  }

  const open = (): void => {
    if (cancelled) return
    let current: WebSocketLike
    try {
      current = connect()
    } catch {
      scheduleReconnect()
      return
    }
    socket = current

    current.onopen = () => {
      if (cancelled || socket !== current) return
      try {
        onOpen?.(current)
      } catch {
        // No se pudo enviar el subscribe: se corta el socket y se reintenta.
        detach(current)
        if (socket === current) socket = null
        try {
          current.close()
        } catch {
          // Ya cerrado.
        }
        scheduleReconnect()
      }
    }
    current.onmessage = (event) => {
      if (cancelled || socket !== current) return
      let candle: Candle | null
      try {
        candle = parse(event.data)
      } catch (error) {
        fatal(error instanceof MarketDataError ? error : new MarketDataError(String(error)))
        return
      }
      if (candle === null) return
      delay = BASE_DELAY_MS // mensaje recibido: la conexión funciona, se reinicia el backoff
      onUpdate(candle)
    }
    current.onerror = () => {
      if (cancelled || socket !== current) return
      scheduleReconnect()
    }
    current.onclose = () => {
      if (cancelled || socket !== current) return
      scheduleReconnect()
    }
  }

  open()
  return () => {
    if (cancelled) return
    cancelled = true
    teardown()
  }
}
