import { Candle } from '@/domain/candles/candle'
import { IndicatorValue } from '@/domain/indicators/indicator'
import { Ema } from '@/domain/indicators/ema'
import { LowestLow } from '@/domain/indicators/lowestLow'
import { Rsi } from '@/domain/indicators/rsi'
import { Sma } from '@/domain/indicators/sma'
import { IndicatorSpec } from '@/domain/strategies/spec'
import { CHART_COLORS } from '@/components/utils/chartColors'

/**
 * Líneas de indicador del chart: nombre por kind, líneas a pintar
 * (`ChartLine`), ajustes por indicador (panel de control) y su cálculo.
 */

export const INDICATOR_KIND_NAMES: Record<IndicatorSpec['kind'], string> = {
  sma: 'SMA',
  ema: 'EMA',
  rsi: 'RSI',
  lowestLow: 'Mínimo',
  const: 'Constante',
}

/** Label de línea de un indicador (`SMA 20`, `Mínimo 20`, `Constante 30`). */
export function indicatorKindLabel(spec: IndicatorSpec): string {
  if (spec.kind === 'const') return `${INDICATOR_KIND_NAMES.const} ${spec.value}`
  return `${INDICATOR_KIND_NAMES[spec.kind]} ${spec.period}`
}

export type ChartLinePane = 'price' | 'lower'

export interface ChartLine {
  /** Identificador estable (`sma`, `ema`, `rsi`, `lowestLow`); la UI lo sincroniza. */
  id: string
  label: string
  color: string
  values: readonly IndicatorValue[]
  pane: ChartLinePane
  /** Rango fijo del eje de precios (p. ej. RSI 0–100) en vez de auto-escalado. */
  fixedRange?: { min: number; max: number }
  referenceLines?: readonly number[]
}

export interface IndicatorToggle {
  enabled: boolean
  /** Entero >= 1; garantizado por el panel de control. */
  period: number
}

export interface IndicatorSettings {
  sma: IndicatorToggle
  ema: IndicatorToggle
  rsi: IndicatorToggle
  lowestLow: IndicatorToggle
}

export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
  sma: { enabled: true, period: 20 },
  ema: { enabled: false, period: 20 },
  rsi: { enabled: false, period: 14 },
  lowestLow: { enabled: false, period: 20 },
}

/** Calcula las líneas de indicador activas (periodos inválidos → `InvalidPeriodError`). */
export function buildLines(candles: readonly Candle[], settings: IndicatorSettings): ChartLine[] {
  const lines: ChartLine[] = []

  if (settings.sma.enabled) {
    lines.push({
      id: 'sma',
      label: `${INDICATOR_KIND_NAMES.sma} ${settings.sma.period}`,
      color: CHART_COLORS.sma,
      values: new Sma(settings.sma.period).calculate(candles),
      pane: 'price',
    })
  }

  if (settings.ema.enabled) {
    lines.push({
      id: 'ema',
      label: `${INDICATOR_KIND_NAMES.ema} ${settings.ema.period}`,
      color: CHART_COLORS.ema,
      values: new Ema(settings.ema.period).calculate(candles),
      pane: 'price',
    })
  }

  if (settings.rsi.enabled) {
    lines.push({
      id: 'rsi',
      label: `${INDICATOR_KIND_NAMES.rsi} ${settings.rsi.period}`,
      color: CHART_COLORS.rsi,
      values: new Rsi(settings.rsi.period).calculate(candles),
      pane: 'lower',
      fixedRange: { min: 0, max: 100 },
      referenceLines: [30, 70],
    })
  }

  if (settings.lowestLow.enabled) {
    lines.push({
      id: 'lowestLow',
      label: `${INDICATOR_KIND_NAMES.lowestLow} ${settings.lowestLow.period}`,
      color: CHART_COLORS.lowestLow,
      values: new LowestLow(settings.lowestLow.period).calculate(candles),
      pane: 'price',
    })
  }

  return lines
}
