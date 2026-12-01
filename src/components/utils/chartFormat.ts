/**
 * Formato de lo que se muestra en el gráfico: leyenda (fecha y precio) y
 * precisión del eje adaptada a la magnitud del último cierre.
 */

/** Timestamp Unix en ms → `"YYYY-MM-DD HH:mm"` en UTC (leyenda del gráfico). */
export function formatChartTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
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
