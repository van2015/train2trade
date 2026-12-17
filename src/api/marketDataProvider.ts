import { DomainError, formatValue } from '@/domain/errors'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'

/** Rango temporal de una consulta de velas (timestamps Unix en ms, límites inclusivos). */
export interface TimeRange {
  from?: number
  to?: number
}

/** Error de un proveedor de datos: red caída, HTTP de error o cuerpo inesperado. */
export class MarketDataError extends DomainError {
  constructor(reason: string, detail?: unknown) {
    super(
      'MarketDataError',
      detail !== undefined ? `${reason} (recibido: ${formatValue(detail)})` : reason,
    )
  }
}

/** Contrato de proveedor de datos: los subsistemas no dependen de un exchange concreto. */
export interface MarketDataProvider {
  /** Identidad del proveedor (claves de persistencia y selector de la UI). */
  readonly id: ProviderId
  /** Tope de velas por petición: el planificador trocea a este ancho. */
  readonly pageSize: number
  /** Velas ascendentes; sin `range` las más recientes. Fallos → `MarketDataError`. */
  getCandles(
    instrument: Instrument,
    timeframe: Timeframe,
    range?: TimeRange,
  ): Promise<readonly Candle[]>
  /**
   * Activos negociables del proveedor (catálogo para el selector de la UI).
   * Fallos → `MarketDataError`; símbolos no representables como `Instrument`
   * se descartan en vez de fallar.
   */
  listInstruments(): Promise<readonly Instrument[]>
  /**
   * Suscripción en vivo de la vela en curso del par/timeframe (plan
   * `live-feed-plan.md`, D6): `onUpdate` recibe cada actualización del stream
   * (OHLCV ya agregado por el exchange, ~1 Hz). Devuelve la cancelación.
   * Ausente ⇒ el proveedor no tiene stream y el feed queda inactivo en
   * silencio. El adapter gestiona reconexión; `onError` se dispara solo en
   * fallos que cortan la suscripción.
   */
  streamCandles?(
    instrument: Instrument,
    timeframe: Timeframe,
    onUpdate: (candle: Candle) => void,
    onError?: (error: MarketDataError) => void,
  ): () => void
}
