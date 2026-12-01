import type {
  AreaData,
  CandlestickData,
  HistogramData,
  LineData,
  UTCTimestamp,
  WhitespaceData,
} from 'lightweight-charts'
import { EquityPoint } from '@/domain/backtest/metrics'
import { Candle } from '@/domain/candles/candle'
import { IndicatorValue } from '@/domain/indicators/indicator'
import { CHART_COLORS } from '@/components/utils/chartColors'

/**
 * Conversión de los datos del dominio a los tipos de lightweight-charts:
 * velas, volumen, líneas (con `null` como blanco) y curva de equity.
 * La paleta vive en `chartColors` y el formato de la leyenda en `chartFormat`.
 */

/** Timestamp Unix en ms → `UTCTimestamp` de lightweight-charts (segundos). */
export function toChartTime(ms: number): UTCTimestamp {
  return Math.floor(ms / 1000) as UTCTimestamp
}

export function toCandlestickData(candles: readonly Candle[]): CandlestickData[] {
  return candles.map((candle) => ({
    time: toChartTime(candle.time),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  }))
}

export function toVolumeData(candles: readonly Candle[]): HistogramData[] {
  return candles.map((candle) => ({
    time: toChartTime(candle.time),
    value: candle.volume,
    color: candle.isBullish ? CHART_COLORS.volumeUp : CHART_COLORS.volumeDown,
  }))
}

/**
 * Valores → línea. Los `null` (calentamiento) van como datos en blanco: si no,
 * la línea uniría los extremos con un segmento falso.
 */
export function toLineData(values: readonly IndicatorValue[]): (LineData | WhitespaceData)[] {
  return values.map((entry) =>
    entry.value === null
      ? { time: toChartTime(entry.time) }
      : { time: toChartTime(entry.time), value: entry.value },
  )
}

export function toEquityAreaData(points: readonly EquityPoint[]): AreaData[] {
  return points.map((point) => ({ time: toChartTime(point.time), value: point.equity }))
}
