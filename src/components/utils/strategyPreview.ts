import { Candle } from '@/domain/candles/candle'
import { IndicatorValue } from '@/domain/indicators/indicator'
import { buildIndicator, IndicatorSpec, StrategySpec } from '@/domain/strategies/spec'
import {
  evaluatePreviewLevels,
  indicatorIssue,
  type StrategyLevel,
  type StrategyLevelKind,
} from '@/domain/strategies/previewLevels'
import { CHART_COLORS } from '@/components/utils/chartColors'
import {
  ChartLine,
  ChartLinePane,
  INDICATOR_KIND_NAMES,
  indicatorKindLabel,
} from '@/components/utils/indicatorLines'

/**
 * Previsualización del editor de estrategias (plan `strategy-preview-plan.md`):
 * módulo **puro** (patrón `chartData.ts`) que traduce un draft a lo dibujable —
 * velas + indicadores + niveles de operación.
 *
 * No ejecuta nada: ni `buildStrategy` (un draft con reglas rotas sigue
 * previsualizable) ni backtest (sin capital/comisiones: el preview es una
 * propiedad de la estrategia, §14). La **evaluación** de los niveles (qué precio
 * toma cada uno y cómo se propagan `entry`/`sl`/`tp`) vive en el dominio
 * (`strategies/previewLevels`); aquí se le añaden id, etiqueta y color. Los
 * indicadores se evalúan **uno a uno** con try/catch: lo roto se omite y se
 * enumera en `issues`.
 */

/** Nivel horizontal evaluado en la última vela (sin histórico: `OperationLevels`). */
export interface PreviewLevel {
  /** Estable para sincronizar `IPriceLine`: `entry` | `tp` | `sl` | `trigger-N`. */
  id: string
  label: string
  price: number
  color: string
}

export interface StrategyPreview {
  window: PreviewWindow
  lines: ChartLine[]
  levels: PreviewLevel[]
  /** `"últimas 90 velas · SMA 30"` (driver = mayor período); null sin velas. */
  legend: string | null
  /** Qué se omitió (`Omitidos: …`) o `"Sin datos para previsualizar"`; null = todo visible. */
  note: string | null
}

/** Sufijo visible de las velas `[from, to)`: la ventana del preview. */
export interface PreviewWindow {
  from: number
  to: number
}

export interface PreviewLines {
  lines: ChartLine[]
  issues: string[]
}

export interface PreviewLevels {
  levels: PreviewLevel[]
  issues: string[]
}

const DEFAULT_WINDOW = 120
const MIN_WINDOW = 60
const MAX_WINDOW = 300

/**
 * Ventana ajustada a la estrategia: últimas `clamp(3 × máximo período, 60, 300)`
 * velas (120 si no hay períodos válidos). Períodos inválidos de un draft a
 * medio escribir (0, NaN, negativos) **no cuentan**: no rompen la ventana.
 */
export function previewWindow(candles: readonly Candle[], spec: StrategySpec): PreviewWindow {
  return { from: Math.max(0, candles.length - windowTarget(spec)), to: candles.length }
}

/** Períodos enteros ≥ 1 de los indicadores que tienen (los `const` no). */
function validPeriods(spec: StrategySpec): number[] {
  const periods: number[] = []
  for (const indicator of spec.indicators) {
    if (indicator.kind === 'const') continue
    if (Number.isInteger(indicator.period) && indicator.period >= 1) {
      periods.push(indicator.period)
    }
  }
  return periods
}

function windowTarget(spec: StrategySpec): number {
  const periods = validPeriods(spec)
  if (periods.length === 0) return DEFAULT_WINDOW
  return Math.min(Math.max(Math.max(...periods) * 3, MIN_WINDOW), MAX_WINDOW)
}

function windowDriver(spec: StrategySpec): string | null {
  let best: { kind: Exclude<IndicatorSpec['kind'], 'const'>; period: number } | null = null
  for (const indicator of spec.indicators) {
    if (indicator.kind === 'const') continue
    if (!Number.isInteger(indicator.period) || indicator.period < 1) continue
    if (best === null || indicator.period > best.period) {
      best = { kind: indicator.kind, period: indicator.period }
    }
  }
  if (best === null) return null
  return `${INDICATOR_KIND_NAMES[best.kind].toUpperCase()} ${best.period}`
}

function windowLegend(range: PreviewWindow, spec: StrategySpec): string | null {
  const length = range.to - range.from
  if (length === 0) return null
  const base = range.from > 0 ? `últimas ${length} velas` : `${length} velas`
  const driver = windowDriver(spec)
  return driver === null ? base : `${base} · ${driver}`
}

/** Color canónico por kind de indicador (misma paleta que el gráfico principal). */
const KIND_COLORS: Record<IndicatorSpec['kind'], string> = {
  sma: CHART_COLORS.sma,
  ema: CHART_COLORS.ema,
  rsi: CHART_COLORS.rsi,
  lowestLow: CHART_COLORS.lowestLow,
  const: CHART_COLORS.constant,
}

/** Rotación para indicadores repetidos del mismo kind (p. ej. dos SMA). */
const EXTRA_COLORS: readonly string[] = [CHART_COLORS.equity, '#00bcd4', '#e91e63', '#ffd54f']

const LEVEL_COLORS = {
  entry: CHART_COLORS.sma,
  tp: CHART_COLORS.up,
  sl: CHART_COLORS.down,
  trigger: CHART_COLORS.ema,
} as const

/**
 * Líneas de indicador del draft: pane por kind (RSI → inferior con rango
 * 0–100; constante → según caiga en el rango de precios), color rotando entre
 * duplicados, `id` por **índice** de spec (los alias pueden duplicarse o estar
 * vacíos a medio editar). Un indicador inválido se omite con su issue.
 */
export function buildPreviewLines(candles: readonly Candle[], spec: StrategySpec): PreviewLines {
  const issues: string[] = []
  if (candles.length === 0) return { lines: [], issues }

  const lines: ChartLine[] = []
  const usedColors = new Set<string>()

  spec.indicators.forEach((indicator, index) => {
    let values: IndicatorValue[]
    try {
      values = buildIndicator(indicator).calculate(candles)
    } catch (error) {
      issues.push(indicatorIssue(indicator, index, error))
      return
    }

    const pane = linePane(indicator, candles)
    const line: ChartLine = {
      id: `indicator-${index}`,
      label: lineLabel(indicator),
      color: pickColor(indicator.kind, usedColors),
      values,
      pane,
    }
    if (indicator.kind === 'rsi') {
      line.fixedRange = { min: 0, max: 100 }
      line.referenceLines = [30, 70]
    } else if (indicator.kind === 'const' && pane === 'lower') {
      line.fixedRange = boundedRange(indicator.value)
    }
    lines.push(line)
  })

  return { lines, issues }
}

/** Labels canónicos por kind de nivel (el trigger numera desde 1). */
const LEVEL_LABELS: Record<Exclude<StrategyLevelKind, 'trigger'>, string> = {
  entry: 'Entrada',
  tp: 'Take profit',
  sl: 'Stop loss',
}

/**
 * Niveles de operación evaluados en la última vela: la regla (qué precio toma
 * cada nivel y cómo se propagan `entry`/`sl`/`tp`) vive en el dominio
 * (`evaluatePreviewLevels`); aquí solo se traduce a lo dibujable — id estable
 * para sincronizar el `IPriceLine`, etiqueta y color.
 */
export function buildPreviewLevels(candles: readonly Candle[], spec: StrategySpec): PreviewLevels {
  const { levels, issues } = evaluatePreviewLevels(candles, spec)
  return { levels: levels.map(toPreviewLevel), issues }
}

/** Nivel del dominio → nivel dibujable. */
function toPreviewLevel(level: StrategyLevel): PreviewLevel {
  if (level.kind === 'trigger') {
    const index = level.triggerIndex ?? 0
    return {
      id: `trigger-${index}`,
      label: `Trigger ${index + 1}`,
      price: level.price,
      color: LEVEL_COLORS.trigger,
    }
  }
  return {
    id: level.kind,
    label: LEVEL_LABELS[level.kind],
    price: level.price,
    color: LEVEL_COLORS[level.kind],
  }
}

/**
 * Preview completo: ventana + líneas + niveles + leyenda + `note` con los
 * issues **deduplicados** (el mismo indicador roto falla al construir líneas y
 * niveles con el mismo mensaje). Sin velas ⇒ todo vacío con el note de datos.
 *
 * Las líneas se calculan sobre el historial **COMPLETO** y se recortan después
 * a la ventana: EMA/RSI tienen memoria (semilla de la vela 1) y calcularlos
 * sobre el trozo cortado los falsearía (hueco de calentamiento al inicio de la
 * ventana + valores distintos). Los niveles se evalúan en la última vela, que
 * siempre cae dentro de la ventana (es un sufijo).
 */
export function buildStrategyPreview(
  candles: readonly Candle[],
  spec: StrategySpec,
): StrategyPreview {
  const range = previewWindow(candles, spec)
  if (candles.length === 0) {
    return {
      window: range,
      lines: [],
      levels: [],
      legend: null,
      note: 'Sin datos para previsualizar',
    }
  }

  const { lines, issues: lineIssues } = buildPreviewLines(candles, spec)
  const { levels, issues: levelIssues } = buildPreviewLevels(candles, spec)
  const issues = [...new Set([...lineIssues, ...levelIssues])]

  return {
    window: range,
    lines: lines.map((line) => ({
      ...line,
      values: line.values.slice(range.from, range.to),
    })),
    levels,
    legend: windowLegend(range, spec),
    note: issues.length > 0 ? `Omitidos: ${issues.join(' · ')}` : null,
  }
}

/** Label de línea: alias si tiene; si no, descripción del kind (`EMA 9`). */
function lineLabel(spec: IndicatorSpec): string {
  return spec.alias !== '' ? spec.alias : indicatorKindLabel(spec)
}

/** Primer color canónico no usado; paleta agotada → canónico aunque repita. */
function pickColor(kind: IndicatorSpec['kind'], used: Set<string>): string {
  for (const candidate of [KIND_COLORS[kind], ...EXTRA_COLORS]) {
    if (!used.has(candidate)) {
      used.add(candidate)
      return candidate
    }
  }
  return KIND_COLORS[kind]
}

function linePane(spec: IndicatorSpec, candles: readonly Candle[]): ChartLinePane {
  if (spec.kind === 'rsi') return 'lower'
  if (spec.kind === 'const') return constPane(spec.value, candles)
  return 'price'
}

function constPane(value: number, candles: readonly Candle[]): ChartLinePane {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const candle of candles) {
    if (candle.low < min) min = candle.low
    if (candle.high > max) max = candle.high
  }
  return value >= min && value <= max ? 'price' : 'lower'
}

/** Rango fijo acotado para una constante sola en el panel inferior (±10%, o ±1). */
function boundedRange(value: number): { min: number; max: number } {
  const pad = Math.abs(value) * 0.1 || 1
  return { min: value - pad, max: value + pad }
}
