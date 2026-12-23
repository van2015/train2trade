import { TickMarkType } from 'lightweight-charts'
import { Timeframe } from '@/domain/candles/timeframe'

/**
 * Formato de lo que se muestra en el gráfico: leyenda (fecha y precio), eje de
 * tiempo y etiqueta del crosshair. **Solo presentación**: los timestamps son
 * epoch ms en UTC y esta capa decide en qué huso se leen (plan
 * `local-timezone-plan.md`, D2/D3).
 */

/** Nombres de mes del eje, cacheados por locale (en UTC, como sus ticks). */
const MONTH_LABELS = new Map<string, Intl.DateTimeFormat>()

/**
 * Timestamp Unix en ms → `"YYYY-MM-DD HH:mm"`.
 *
 * Sin `timeframe` se usa el **huso del navegador**; con timeframe se usa UTC
 * solo en `1d` —las velas diarias abren a 00:00 UTC y en el navegador local
 * se leerían un día antes— y el navegador en el resto (D2).
 */
export function formatChartTime(ms: number, timeframe?: Timeframe): string {
  return usesUtc(timeframe) ? utc(ms) : local(ms)
}

/** Etiqueta del crosshair: la hora local en intradía, la fecha UTC en `1d` (D4). */
export function formatCrosshairTime(ms: number, timeframe?: Timeframe): string {
  const date = new Date(ms)
  if (usesUtc(timeframe))
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Etiqueta del eje por tipo de tick (D3): los ticks de **fecha** van en UTC —
 * marcan el día del exchange, así un gráfico diario no se desplaza un día— y
 * los de **hora** en el huso del navegador, que es lo que se quiere ver.
 */
export function formatAxisTick(ms: number, tickMarkType: TickMarkType, locale: string): string {
  const date = new Date(ms)
  switch (tickMarkType) {
    case TickMarkType.Year:
      return String(date.getUTCFullYear())
    case TickMarkType.Month:
      return monthLabel(locale, date)
    case TickMarkType.DayOfMonth:
      return String(date.getUTCDate())
    case TickMarkType.Time:
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`
    case TickMarkType.TimeWithSeconds:
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    default:
      return local(ms)
  }
}

/** Precio/volumen para la leyenda: hasta 8 decimales, sin notación científica. */
export function formatChartPrice(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 8 })
}

/** Precisión adaptada a la magnitud del último cierre (evita mostrar altcoins como `0.00`). */
export function priceFormatFor(lastClose: number): { precision: number; minMove: number } {
  const magnitude = Math.abs(lastClose)
  if (magnitude >= 1_000) return { precision: 2, minMove: 0.01 }
  if (magnitude >= 1) return { precision: 4, minMove: 0.0001 }
  if (magnitude >= 0.01) return { precision: 6, minMove: 0.000001 }
  return { precision: 8, minMove: 0.00000001 }
}

/** Las velas diarias abren a 00:00 UTC: en el navegador local se leerían un día antes (D2). */
function usesUtc(timeframe?: Timeframe): boolean {
  return timeframe?.code === Timeframe.DAY.code
}

/** `"YYYY-MM-DD HH:mm"` en UTC (la forma de siempre). */
function utc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
}

/** `"YYYY-MM-DD HH:mm"` en el huso del navegador. */
function local(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Mes corto en UTC para el tick de mes (el formateador impone su zona). */
function monthLabel(locale: string, date: Date): string {
  let formatter = MONTH_LABELS.get(locale)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
    MONTH_LABELS.set(locale, formatter)
  }
  return formatter.format(date)
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}
