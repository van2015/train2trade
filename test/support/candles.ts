import { Candle } from '@/domain/candles/candle'

/**
 * Vela "típica" para fixtures: OHLC en torno al cierre (`open = close`,
 * `high = close + 1`, `low = close - 1`) y volumen 1. Los tests que necesitan
 * otra forma (rango fijo, lows distintos de los cierres, tiempo por índice…)
 * construyen su variante local.
 */
export function candle(time: number, close: number): Candle {
  return Candle.from({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 })
}

export interface CandleSeriesOptions {
  /** Timestamp de la primera vela (por defecto 1000). */
  startMs?: number
  /** Separación entre velas en ms (por defecto 60_000 = 1 min). */
  stepMs?: number
  /** Desplazamiento adicional sobre `startMs` (para derivar series de la misma base). */
  offsetMs?: number
}

export interface RangeCandleOptions {
  open?: number
  high?: number
  low?: number
}

/**
 * Vela de rango para fixtures de broker: `close` a media entre `high` y `low`,
 * volumen 10. El tiempo lo decide quien la construye (p. ej. `t0 + index * step`).
 */
export function rangeCandle(
  time: number,
  { open = 100, high = 110, low = 90 }: RangeCandleOptions = {},
): Candle {
  return Candle.from({ time, open, high, low, close: (high + low) / 2, volume: 10 })
}

/**
 * Serie de velas **planas** (`open = high = low = close = precio`, volumen 1) con
 * tiempos regulares `startMs + offsetMs + index * stepMs`. Los indicadores usan los
 * defaults; las sesiones de backtest/replay pasan su propio `startMs`/`stepMs`.
 */
export function candlesFrom(
  prices: readonly number[],
  { startMs = 1000, stepMs = 60_000, offsetMs = 0 }: CandleSeriesOptions = {},
): Candle[] {
  return prices.map((price, index) =>
    Candle.from({
      time: startMs + offsetMs + index * stepMs,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 1,
    }),
  )
}

/** Timestamp base de los fixtures (idéntico en todos los ficheros). */
export const t0 = 1_700_000_000_000

/** Paso entre velas de los fixtures (1 minuto). */
export const STEP_MS = 60_000

/** Timestamp de la vela `index` de un fixture de perfil de volumen (1 min de paso). */
export function profileTime(index: number): number {
  return 1_000_000 + index * STEP_MS
}

/**
 * Vela para fixtures de perfil de volumen: rango `[low, high]` y volumen dados.
 * Por defecto alcista (`close > open`); `bullish: false` la hace bajista, lo
 * que reparte su volumen a `downVolume`.
 */
export function profileCandle(
  index: number,
  low: number,
  high: number,
  volume: number,
  bullish = true,
): Candle {
  return Candle.from({
    time: profileTime(index),
    open: bullish ? low : high,
    high,
    low,
    close: bullish ? high : low,
    volume,
  })
}

/**
 * Serie de precios de los E2E: cruce SMA(2)/SMA(3) al alza en i4 (130 > 106.67)
 * y a la baja en i7; los calentamientos no disparan.
 */
export const PRICES = [100, 100, 100, 90, 130, 130, 130, 100, 100]
